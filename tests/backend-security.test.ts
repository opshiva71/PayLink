import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Hash } from 'viem'
import { manageMessage } from '../src/lib/auth'
import { metadataHash } from '../src/lib/metadata'
import { createApp } from '../server/app'
import { loadConfig } from '../server/config'
import { importLegacyJson } from '../server/legacy-import'
import { Repo } from '../server/repo'
import { makeEnv, type Env } from './backend-env'

let env: Env
beforeAll(async () => {
  env = await makeEnv(8552)
}, 60_000)
afterAll(() => env.chain.stop())

const nowSec = () => Math.floor(Date.now() / 1000)

describe('configuration safety', () => {
  const base = { VITE_PAYLINK_TESTNET_ADDRESS: '0x35d82a2bac807dcd07f8195747b49fec793cbd1d' }
  test('production refuses to start without a CORS allowlist or bundled frontend', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow('CORS_ORIGINS')
  })
  test('a wildcard CORS origin is never accepted', () => {
    expect(() => loadConfig({ ...base, CORS_ORIGINS: '*' })).toThrow('explicit origins')
  })
  test('picks Postgres from DATABASE_URL and SQLite otherwise; mainnet only by explicit setting', () => {
    expect(loadConfig({ ...base, DATABASE_URL: 'postgres://u:p@h:5432/db', CORS_ORIGINS: 'https://a.example' }).isPostgres).toBe(true)
    const local = loadConfig(base)
    expect(local.isPostgres).toBe(false)
    expect(local.network).toBe('arc-testnet')
    expect(local.chainId).toBe(5042002)
    expect(loadConfig({ ...base, PAYLINK_NETWORK: 'arc-mainnet' }).chainId).toBe(5042)
  })
})

describe('request handling', () => {
  test('CORS allows only listed origins', async () => {
    const ok = await env.call('GET', '/health', undefined, { origin: 'https://app.example.com' })
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://app.example.com')
    const bad = await env.call('GET', '/health', undefined, { origin: 'https://evil.example' })
    expect(bad.headers.get('access-control-allow-origin')).toBe(null)
    const preflight = await env.app(new Request('http://t/requests', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }))
    expect(preflight.status).toBe(403)
  })

  test('bodies must be small JSON objects', async () => {
    const id = `0x${'ab'.repeat(32)}`
    const noType = await env.app(new Request(`http://t/requests/${id}/metadata`, { method: 'POST', body: '{}' }))
    expect(noType.status).toBe(415)
    expect((await env.call('POST', `/requests/${id}/metadata`, 'not json')).status).toBe(400)
    expect((await env.call('POST', `/requests/${id}/metadata`, JSON.stringify({ title: 'x'.repeat(6000) }))).status).toBe(413)
    expect((await env.call('POST', '/payments/verify', '[]')).status).toBe(400)
  })

  test('responses carry security headers', async () => {
    const res = await env.call('GET', '/health')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  test('rate limiting answers 429 with Retry-After', async () => {
    const limited = createApp({ config: { ...env.config, rateLimits: { read: 3, write: 20, verify: 30 } }, client: env.chain.client, repo: env.repo, contract: env.payLink })
    const codes: number[] = []
    for (let i = 0; i < 5; i++) codes.push((await limited(new Request('http://t/health'), '198.51.100.1')).status)
    expect(codes).toEqual([200, 200, 200, 429, 429])
    const blocked = await limited(new Request('http://t/health'), '198.51.100.1')
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect((await limited(new Request('http://t/health'), '198.51.100.2')).status).toBe(200) // other clients unaffected
  })

  test('errors never leak internals', async () => {
    const secretClient = { ...env.chain.client, readContract: () => Promise.reject(new Error('connect ECONNREFUSED http://10.0.0.5:8545 secret-token')) }
    const a = createApp({ config: env.config, client: secretClient as never, repo: env.repo, contract: env.payLink })
    const res = await a(new Request(`http://t/requests/0x${'12'.repeat(32)}`), '198.51.100.3')
    const text = await res.text()
    expect(res.status).toBe(502)
    expect(text.includes('secret-token') || text.includes('10.0.0.5')).toBe(false)

    const brokenRepo = Object.create(env.repo, { paymentsByTx: { value: () => Promise.reject(new Error('password=hunter2 in sql')) } }) as typeof env.repo
    const b = createApp({ config: env.config, client: env.chain.client, repo: brokenRepo, contract: env.payLink })
    const boom = await b(new Request(`http://t/payments/tx/0x${'12'.repeat(32)}`), '198.51.100.4')
    const boomText = await boom.text()
    expect(boom.status).toBe(500)
    expect(boomText.includes('hunter2')).toBe(false)
    expect(JSON.parse(boomText).requestId).toBeTruthy()
  })
})

describe('managing link details requires the creator wallet', () => {
  async function sign(id: Hash, visible: boolean, who = env.merchant, issuedAt = nowSec(), action = visible ? 'publish' : 'unpublish') {
    const message = manageMessage({ action: action as 'publish' | 'unpublish', requestId: id, chainId: env.config.chainId, contract: env.payLink, issuedAt })
    return { issuedAt, signature: await who.signMessage({ message }) }
  }

  test('hide and show with the creator signature; wrong signer, stale, replayed or mismatched signatures fail', async () => {
    const meta = { title: 'Private-ish', description: 'd' }
    const id = await env.createRequest({ hash: metadataHash(meta) })
    await env.call('POST', `/requests/${id}/metadata`, meta)

    const stranger = await sign(id, false, env.other)
    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: false, auth: stranger })).json.code).toBe('auth_failed')

    const stale = await sign(id, false, env.merchant, nowSec() - 1000)
    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: false, auth: stale })).json.code).toBe('auth_expired')

    const wrongAction = await sign(id, false, env.merchant, nowSec(), 'publish')
    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: false, auth: wrongAction })).json.code).toBe('auth_failed')

    const hide = await sign(id, false)
    const hidden = await env.call('PATCH', `/requests/${id}/metadata`, { visible: false, auth: hide })
    expect(hidden.status).toBe(200)
    expect((await env.call('GET', `/requests/${id}/metadata`)).status).toBe(404)
    const list = await env.call('GET', `/merchants/${env.merchant.account.address}/requests`)
    const row = (list.json.requests as { id: string; metadata: unknown }[]).find((r) => r.id.toLowerCase() === id.toLowerCase())
    expect(row?.metadata).toBe(null)

    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: false, auth: hide })).json.code).toBe('auth_replayed')

    const show = await sign(id, true)
    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: true, auth: show })).status).toBe(200)
    expect((await env.call('GET', `/requests/${id}/metadata`)).json.title).toBe('Private-ish')
  })

  test('input shape is validated', async () => {
    const id = `0x${'cd'.repeat(32)}`
    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: 'yes' })).status).toBe(400)
    expect((await env.call('PATCH', `/requests/${id}/metadata`, { visible: true, auth: { issuedAt: 1, signature: '0x12' } })).status).toBe(400)
  })
})

describe('database migration and static hosting', () => {
  test('earlier JSON-store data is imported once and keeps its creator', async () => {
    const repo = new Repo(env.db, env.scope + 2000, env.payLink)
    const dir = mkdtempSync(join(tmpdir(), 'paylink-'))
    const file = join(dir, 'store.json')
    const id = `0x${'ee'.repeat(32)}`
    writeFileSync(file, JSON.stringify({ requests: { [id]: { id, merchant: env.merchant.account.address, txHash: `0x${'11'.repeat(32)}`, blockNumber: '5' } }, metadata: { [id]: { title: 'Old title', description: 'kept', createdAt: 1_700_000_000_000 } }, payments: {} }))
    const first = await importLegacyJson(repo, file)
    expect(first).toEqual({ imported: true, requests: 1, metadata: 1, payments: 0 })
    expect((await repo.getMetadata(id))?.title).toBe('Old title')
    expect(existsSync(file)).toBe(false)
    expect((await importLegacyJson(repo, file)).imported).toBe(false)
  })

  test('serves the built frontend and API from one origin, and never files outside the build folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'paylink-static-'))
    writeFileSync(join(dir, 'index.html'), '<html><body>PayLink app</body></html>')
    const a = createApp({ config: { ...env.config, serveStatic: true, staticDir: dir }, client: env.chain.client, repo: env.repo, contract: env.payLink })
    const spa = await a(new Request('http://t/pay/0xabc'), '198.51.100.5')
    expect(await spa.text()).toContain('PayLink app')
    const api = await a(new Request('http://t/api/health'), '198.51.100.5')
    expect((await api.json() as { ok: boolean }).ok).toBe(true)
    const traversal = await a(new Request('http://t/..%2f..%2f..%2fetc/passwd'), '198.51.100.5')
    expect((await traversal.text()).includes('root:')).toBe(false)
  })
})
