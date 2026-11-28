import { existsSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { isAddress, isHash, keccak256, toBytes, type Address, type Hash, type Hex, type PublicClient } from 'viem'
import { AUTH_WINDOW_SECONDS, manageMessage } from '../src/lib/auth'
import { metadataHash, validateMetadata } from '../src/lib/metadata'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import { VerificationError, verifyPaymentTx, type Expectation } from './chain'
import type { Config } from './config'
import type { Indexer } from './indexer'
import type { Repo } from './repo'
import { API_SECURITY_HEADERS, RateLimiter, clientIp, corsHeaders, log, readJsonBody, type LimitGroup } from './security'

export interface AppDeps {
  config: Config
  client: PublicClient
  repo: Repo
  contract: Address
  indexer?: Indexer
  now?: () => number
}

const MAX_PENDING_VERIFICATIONS = 40
const VERIFY_WAIT_MS = 40_000
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' }

export function createApp(deps: AppDeps) {
  const { config, client, repo, contract, indexer } = deps
  const now = deps.now ?? Date.now
  const limiter = new RateLimiter(config.rateLimits, 60_000, now)
  let pendingVerifications = 0

  const json = (req: Request, data: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), {
      status,
      headers: { 'content-type': 'application/json', ...API_SECURITY_HEADERS, ...corsHeaders(req, config), ...extra },
    })
  const fail = (req: Request, status: number, error: string, code?: string, extra: Record<string, string> = {}) => json(req, { error, code }, status, extra)

  async function requestView(id: Hash) {
    const [request, status, remaining] = await Promise.all([
      client.readContract({ address: contract, abi: payLinkAbi, functionName: 'getRequest', args: [id] }),
      client.readContract({ address: contract, abi: payLinkAbi, functionName: 'requestStatus', args: [id] }),
      client.readContract({ address: contract, abi: payLinkAbi, functionName: 'remainingAmount', args: [id] }),
    ])
    const meta = await repo.getMetadata(id)
    const visible = meta?.visible ? { title: meta.title, description: meta.description, createdAt: meta.createdAt } : null
    return { id, request, status, remaining, metadata: visible, metadataHidden: Boolean(meta && !meta.visible) }
  }

  const isNotFound = (err: unknown) => String((err as Error)?.message ?? err).includes('RequestNotFound')

  async function onchainRequest(id: Hash) {
    return client.readContract({ address: contract, abi: payLinkAbi, functionName: 'getRequest', args: [id] })
  }

  async function handleRoute(req: Request, path: string, ip: string): Promise<Response> {
    const parts = path.split('/').filter(Boolean)
    const method = req.method
    const group: LimitGroup = method === 'GET' ? 'read' : path === '/payments/verify' ? 'verify' : 'write'
    const wait = limiter.check(ip, group)
    if (wait > 0) return fail(req, 429, 'Too many requests. Please slow down.', 'rate_limited', { 'retry-after': String(wait) })

    if (method === 'GET' && path === '/health') {
      return json(req, { ok: true, network: config.network, chainId: config.chainId, contract, indexer: indexer?.status ?? null })
    }
    if (method === 'GET' && path === '/ready') {
      try {
        await repo.ping()
        await client.getBlockNumber({ cacheTime: 0 })
        return json(req, { ready: true })
      } catch {
        return fail(req, 503, 'Not ready: database or blockchain RPC unavailable', 'not_ready')
      }
    }

    // ---- requests ----
    if (parts[0] === 'requests' && parts[1]) {
      const id = parts[1]
      if (!isHash(id)) return fail(req, 400, 'Invalid request id', 'bad_request')
      const sub = parts[2]

      if (method === 'GET' && parts.length === 2) {
        try {
          const view = await requestView(id)
          return json(req, { ...view, payments: await repo.paymentsByRequest(id) })
        } catch (err) {
          return isNotFound(err) ? fail(req, 404, 'Payment request not found onchain', 'not_found') : fail(req, 502, 'Could not read the blockchain', 'rpc_error')
        }
      }

      if (method === 'GET' && sub === 'metadata' && parts.length === 3) {
        const meta = await repo.getMetadata(id)
        if (!meta || !meta.visible) return fail(req, 404, 'No public details for this request', 'not_found')
        return json(req, { id, creator: meta.creator, title: meta.title, description: meta.description, createdAt: meta.createdAt })
      }

      // Creation is authenticated by the chain itself: the creator committed keccak256(text) onchain, so only
      // text that hashes to that value is accepted, and the stored creator is the onchain merchant.
      if (method === 'POST' && sub === 'metadata' && parts.length === 3) {
        const parsed = await readJsonBody(req)
        if (!parsed.ok) return fail(req, parsed.status, parsed.error, 'bad_request')
        const meta = validateMetadata(parsed.body)
        if (!meta) return fail(req, 400, 'Title (1-80 chars) is required; description max 280 chars', 'bad_request')
        const existing = await repo.getMetadata(id)
        if (existing) return json(req, { ok: true, metadata: { title: existing.title, description: existing.description } })
        let onchain
        try {
          onchain = await onchainRequest(id)
        } catch (err) {
          return isNotFound(err) ? fail(req, 404, 'Payment request not found onchain', 'not_found') : fail(req, 502, 'Could not read the blockchain', 'rpc_error')
        }
        if (onchain.metadataHash.toLowerCase() !== metadataHash(meta).toLowerCase()) {
          return fail(req, 422, 'Details do not match the hash recorded onchain', 'hash_mismatch')
        }
        const stored = await repo.insertMetadata(id, onchain.merchant, meta, Math.floor(now() / 1000))
        return json(req, { ok: true, metadata: { title: stored.title, description: stored.description } }, 201)
      }

      // Managing existing details (hide / show) requires a wallet signature from the onchain creator.
      if (method === 'PATCH' && sub === 'metadata' && parts.length === 3) {
        const parsed = await readJsonBody(req)
        if (!parsed.ok) return fail(req, parsed.status, parsed.error, 'bad_request')
        const { visible, auth } = parsed.body as { visible?: unknown; auth?: { issuedAt?: unknown; signature?: unknown } }
        if (typeof visible !== 'boolean' || !auth || !Number.isInteger(auth.issuedAt) || typeof auth.signature !== 'string' || !/^0x[0-9a-fA-F]{130,}$/.test(auth.signature)) {
          return fail(req, 400, 'Body needs visible (boolean) and auth { issuedAt, signature }', 'bad_request')
        }
        const issuedAt = auth.issuedAt as number
        const nowSec = Math.floor(now() / 1000)
        if (Math.abs(nowSec - issuedAt) > AUTH_WINDOW_SECONDS) return fail(req, 401, 'Signature expired. Sign again.', 'auth_expired')
        const meta = await repo.getMetadata(id)
        if (!meta) return fail(req, 404, 'No details stored for this request', 'not_found')
        let onchain
        try {
          onchain = await onchainRequest(id)
        } catch {
          return fail(req, 502, 'Could not read the blockchain', 'rpc_error')
        }
        const message = manageMessage({ action: visible ? 'publish' : 'unpublish', requestId: id, chainId: config.chainId, contract, issuedAt })
        let valid = false
        try {
          valid = await client.verifyMessage({ address: onchain.merchant, message, signature: auth.signature as Hex })
        } catch {
          valid = false
        }
        if (!valid) return fail(req, 401, 'Signature does not match the link creator', 'auth_failed')
        const fresh = await repo.consumeSignature(keccak256(toBytes(auth.signature)), nowSec + AUTH_WINDOW_SECONDS * 2, nowSec)
        if (!fresh) return fail(req, 401, 'This signature was already used', 'auth_replayed')
        await repo.setVisibility(id, visible, nowSec)
        return json(req, { ok: true, visible })
      }
    }

    // ---- lists ----
    if (method === 'GET' && (parts[0] === 'merchants' || parts[0] === 'payers') && parts.length === 3) {
      const addr = parts[1]
      if (!isAddress(addr)) return fail(req, 400, 'Invalid address', 'bad_request')
      await indexer?.syncOnce().catch(() => undefined)

      if (parts[0] === 'merchants' && parts[2] === 'requests') {
        const rows = await repo.requestsByMerchant(addr)
        const meta = await repo.visibleMetadataByCreator(addr)
        const views = []
        for (let i = 0; i < rows.length; i += 20) {
          const chunk = await Promise.all(rows.slice(i, i + 20).map((r) => requestView(r.id).catch(() => null)))
          views.push(...chunk)
        }
        const requests = views.filter((v): v is NonNullable<typeof v> => v !== null).map((v) => ({ ...v, metadata: meta.get(v.id.toLowerCase()) ?? null }))
        return json(req, { requests, indexer: indexer?.status ?? null })
      }
      if (parts[0] === 'merchants' && parts[2] === 'payments') return json(req, { payments: await repo.paymentsByMerchant(addr), indexer: indexer?.status ?? null })
      if (parts[0] === 'payers' && parts[2] === 'payments') return json(req, { payments: await repo.paymentsByPayer(addr), indexer: indexer?.status ?? null })
    }

    // ---- payments & receipts ----
    if (method === 'GET' && parts[0] === 'payments' && parts[1] === 'tx' && parts.length === 3) {
      if (!isHash(parts[2])) return fail(req, 400, 'Invalid transaction hash', 'bad_request')
      return json(req, { payments: await repo.paymentsByTx(parts[2]) })
    }

    if (method === 'GET' && parts[0] === 'receipts' && parts.length === 2) {
      if (!isHash(parts[1])) return fail(req, 400, 'Invalid transaction hash', 'bad_request')
      const payments = await repo.paymentsByTx(parts[1])
      if (payments.length === 0) return fail(req, 404, 'No verified payment for this transaction. Verify it first.', 'not_verified')
      const receipts = await Promise.all(
        payments.map(async (payment) => {
          const meta = await repo.getMetadata(payment.requestId)
          return { payment, title: meta?.visible ? meta.title : null, description: meta?.visible ? meta.description : null }
        }),
      )
      return json(req, { receipts })
    }

    if (method === 'POST' && path === '/payments/verify') {
      const parsed = await readJsonBody(req)
      if (!parsed.ok) return fail(req, parsed.status, parsed.error, 'bad_request')
      const { txHash, expect: rawExpect } = parsed.body as { txHash?: unknown; expect?: Record<string, unknown> }
      if (typeof txHash !== 'string' || !isHash(txHash)) return fail(req, 400, 'Invalid transaction hash', 'bad_request')
      const expect: Expectation = {}
      if (rawExpect !== undefined) {
        if (typeof rawExpect !== 'object' || rawExpect === null) return fail(req, 400, 'Invalid expectation', 'bad_request')
        if (rawExpect.requestId !== undefined) { if (typeof rawExpect.requestId !== 'string' || !isHash(rawExpect.requestId)) return fail(req, 400, 'Invalid expected request id', 'bad_request'); expect.requestId = rawExpect.requestId }
        for (const k of ['payer', 'recipient', 'token'] as const) {
          const v = rawExpect[k]
          if (v !== undefined) { if (typeof v !== 'string' || !isAddress(v)) return fail(req, 400, `Invalid expected ${k}`, 'bad_request'); expect[k] = v }
        }
        if (rawExpect.amount !== undefined) { if (typeof rawExpect.amount !== 'string' || !/^\d{1,78}$/.test(rawExpect.amount)) return fail(req, 400, 'Invalid expected amount', 'bad_request'); expect.amount = BigInt(rawExpect.amount) }
      }
      if (pendingVerifications >= MAX_PENDING_VERIFICATIONS) return fail(req, 429, 'Too many verifications in progress', 'busy', { 'retry-after': '5' })
      pendingVerifications++
      try {
        // The browser's claim is only a question ("is this the payment I expect?"). The chain gives the answer.
        const records = await verifyPaymentTx(client, contract, config.chainId, txHash, { waitMs: VERIFY_WAIT_MS, expect })
        for (const r of records) await repo.insertPayment(r)
        return json(req, { verified: true, payments: await repo.paymentsByTx(txHash) })
      } catch (err) {
        if (err instanceof VerificationError) {
          const status = err.code === 'pending' ? 202 : err.code === 'not_found' ? 404 : 422
          return json(req, { verified: false, code: err.code, error: err.message }, status)
        }
        log('warn', 'verify_rpc_error', { message: String((err as Error)?.message ?? err).slice(0, 160) })
        return fail(req, 502, 'Could not reach the blockchain RPC', 'rpc_error')
      } finally {
        pendingVerifications--
      }
    }

    return fail(req, 404, 'Not found', 'not_found')
  }

  function serveStatic(req: Request, path: string): Response {
    const root = normalize(config.staticDir)
    const candidate = normalize(join(root, path))
    const insideRoot = candidate === root || candidate.startsWith(root + '/')
    const direct = insideRoot && existsSync(candidate) && statSync(candidate).isFile() ? candidate : null
    const file = direct ?? join(root, 'index.html')
    if (!existsSync(file)) return new Response('Frontend build not found. Run "bun run build".', { status: 404 })
    const hashed = file.includes('/assets/')
    return new Response(Bun.file(file), {
      headers: {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
      },
    })
  }

  return async function handle(req: Request, socketIp?: string): Promise<Response> {
    const requestId = crypto.randomUUID().slice(0, 8)
    const started = now()
    const url = new URL(req.url)
    let path = url.pathname.replace(/\/+$/, '') || '/'
    const ip = clientIp(req, config, socketIp)
    try {
      if (config.serveStatic) {
        if (path === '/api' || path.startsWith('/api/')) path = path.slice(4) || '/'
        else if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, path)
      }
      if (req.method === 'OPTIONS') {
        const headers = corsHeaders(req, config)
        return new Response(null, { status: Object.keys(headers).length ? 204 : 403, headers: { ...API_SECURITY_HEADERS, ...headers } })
      }
      const res = await handleRoute(req, path, ip)
      log('info', 'request', { id: requestId, method: req.method, path: path.length > 80 ? 'long' : path, status: res.status, ms: now() - started })
      return res
    } catch (err) {
      // Details stay in the server log; the client only gets a reference.
      log('error', 'unhandled', { id: requestId, path, message: String((err as Error)?.message ?? err).slice(0, 300) })
      return json(req, { error: 'Internal server error', code: 'internal', requestId }, 500)
    }
  }
}
