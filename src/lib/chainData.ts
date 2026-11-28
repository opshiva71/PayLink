import type { Address, Hex, PublicClient } from 'viem'
import { ACTIVE_NETWORK, requirePayLinkAddress } from '@/config/network'
import { payLinkAbi } from '@/contracts/payLinkAbi'
import type { PaymentRecord, RequestStatusValue, RequestView } from '@/lib/api'
import { cachedMetadataFor } from '@/lib/metadataCache'

/**
 * Chain-first data layer. The PayLink contract is the source of truth for links and payments:
 * requests are found through the indexed PaymentRequestCreated event (filtered by creator wallet),
 * their current state through getRequest, and payments through PaymentCompleted events.
 * No backend is needed for any of this.
 */

const START_SPAN = 20_000n
const MIN_SPAN = 500n
const MAX_SPAN = 1_000_000n
const REORG_DEPTH = 30n
/** Used only when the deployment block is unknown, so the first scan is bounded instead of starting at block 0. */
const FALLBACK_LOOKBACK = 200_000n

/** Which contract on which chain to read. Defaults to the app's active network. */
export interface ChainTarget {
  contract: Address
  chainId: number
  deployBlock?: bigint
}

export const activeTarget = (): ChainTarget => ({ contract: requirePayLinkAddress(), chainId: ACTIVE_NETWORK.chainId, deployBlock: ACTIVE_NETWORK.deployBlock })

export class ChainReadError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message)
  }
}

/** Fetches logs in adaptive block ranges: grows the range while the RPC accepts it, halves it when the RPC refuses. */
async function scanRange<T>(from: bigint, to: bigint, fetchRange: (f: bigint, t: bigint) => Promise<T[]>): Promise<T[]> {
  const out: T[] = []
  let span = START_SPAN
  let cursor = from
  while (cursor <= to) {
    const end = cursor + span - 1n > to ? to : cursor + span - 1n
    try {
      out.push(...(await fetchRange(cursor, end)))
      cursor = end + 1n
      span = span * 2n > MAX_SPAN ? MAX_SPAN : span * 2n
    } catch (err) {
      if (span <= MIN_SPAN) throw new ChainReadError('The blockchain RPC rejected the log query', err)
      span = span / 2n < MIN_SPAN ? MIN_SPAN : span / 2n
    }
  }
  return out
}

interface ScanCache<T> {
  scanned: string
  items: T[]
}

const cacheKey = (target: ChainTarget, kind: string, scope: string) =>
  `paylink:scan:v1:${target.chainId}:${target.contract.toLowerCase()}:${kind}:${scope.toLowerCase()}`

function readCache<T>(key: string): ScanCache<T> | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as ScanCache<T> | null
    return parsed && typeof parsed.scanned === 'string' && Array.isArray(parsed.items) ? parsed : null
  } catch {
    return null
  }
}

export interface ScanResult<T> {
  items: T[]
  /** True when the deployment block is unknown, so only a recent window was searched. */
  partialHistory: boolean
}

/** Scans forward from the last cached block (with a reorg overlap) and merges results by key. */
async function incrementalScan<T>(
  target: ChainTarget,
  key: string,
  head: bigint,
  keyOf: (item: T) => string,
  fetchRange: (f: bigint, t: bigint) => Promise<T[]>,
): Promise<ScanResult<T>> {
  const cache = readCache<T>(key)
  const deploy = target.deployBlock
  const partialHistory = deploy === undefined
  const floor = deploy ?? (head > FALLBACK_LOOKBACK ? head - FALLBACK_LOOKBACK : 0n)
  const resumeFrom = cache ? BigInt(cache.scanned) - REORG_DEPTH : floor
  const from = resumeFrom < floor ? floor : resumeFrom

  const fresh = from <= head ? await scanRange(from, head, fetchRange) : []
  const merged = new Map<string, T>((cache?.items ?? []).map((i) => [keyOf(i), i]))
  for (const item of fresh) merged.set(keyOf(item), item)
  const items = [...merged.values()]
  try {
    localStorage.setItem(key, JSON.stringify({ scanned: head.toString(), items } satisfies ScanCache<T>))
  } catch {
    // storage full or unavailable: results are still returned, just not cached
  }
  return { items, partialHistory }
}

export interface CreatedRecord {
  id: Hex
  txHash: Hex
  blockNumber: string
}

/** Every request created by this wallet, straight from the contract's events. */
export async function fetchCreatedRequests(client: PublicClient, merchant: Address, head: bigint, target: ChainTarget = activeTarget()): Promise<ScanResult<CreatedRecord>> {
  const address = target.contract
  return incrementalScan<CreatedRecord>(
    target,
    cacheKey(target, 'created', merchant),
    head,
    (r) => r.id.toLowerCase(),
    async (fromBlock, toBlock) => {
      const logs = await client.getContractEvents({ address, abi: payLinkAbi, eventName: 'PaymentRequestCreated', args: { merchant }, fromBlock, toBlock })
      return logs.map((l) => ({ id: l.args.id as Hex, txHash: l.transactionHash, blockNumber: l.blockNumber.toString() }))
    },
  )
}

/**
 * Records a just-created request in the local scan cache so it is listed immediately,
 * even if the RPC node serving the next read is a block or two behind.
 */
export function rememberCreated(merchant: Address, record: CreatedRecord, target: ChainTarget = activeTarget()) {
  const key = cacheKey(target, 'created', merchant)
  const cache = readCache<CreatedRecord>(key)
  const items = new Map((cache?.items ?? []).map((i) => [i.id.toLowerCase(), i]))
  items.set(record.id.toLowerCase(), record)
  try {
    // keep `scanned` as it was: the next scan still re-reads from there, so nothing is skipped
    const scanned = cache?.scanned ?? (target.deployBlock ?? BigInt(record.blockNumber)).toString()
    localStorage.setItem(key, JSON.stringify({ scanned, items: [...items.values()] } satisfies ScanCache<CreatedRecord>))
  } catch {
    // storage unavailable: the next chain scan will still find the request
  }
}

type CompletedLog = {
  args: { requestId?: Hex; receiptId?: bigint; payer?: Address; recipient?: Address; token?: Address; amount?: bigint; totalPaid?: bigint; requestCompleted?: boolean; timestamp?: bigint }
  transactionHash: Hex
  logIndex: number
  blockNumber: bigint
}

function toPaymentRecord(l: CompletedLog): PaymentRecord {
  const a = l.args
  return {
    key: `${l.transactionHash.toLowerCase()}:${l.logIndex}`,
    txHash: l.transactionHash,
    logIndex: l.logIndex,
    blockNumber: l.blockNumber.toString(),
    receiptId: (a.receiptId ?? 0n).toString(),
    requestId: a.requestId as Hex,
    payer: a.payer as Address,
    recipient: a.recipient as Address,
    token: a.token as Address,
    amount: (a.amount ?? 0n).toString(),
    totalPaid: (a.totalPaid ?? 0n).toString(),
    requestCompleted: Boolean(a.requestCompleted),
    timestamp: Number(a.timestamp ?? 0n),
    verifiedAt: 0,
    source: 'indexer',
  }
}

const sortPayments = (p: PaymentRecord[]) => p.sort((a, b) => b.timestamp - a.timestamp || Number(BigInt(b.receiptId) - BigInt(a.receiptId)))

/** Payments received on the given requests (PaymentCompleted events filtered by request id). */
export async function fetchPaymentsForRequests(client: PublicClient, ids: Hex[], scope: string, head: bigint, target: ChainTarget = activeTarget()): Promise<ScanResult<PaymentRecord>> {
  if (ids.length === 0) return { items: [], partialHistory: target.deployBlock === undefined }
  const address = target.contract
  const idSet = new Set(ids.map((i) => i.toLowerCase()))
  const result = await incrementalScan<PaymentRecord>(
    target,
    cacheKey(target, 'received', scope),
    head,
    (p) => p.key,
    async (fromBlock, toBlock) => {
      const out: PaymentRecord[] = []
      for (let i = 0; i < ids.length; i += 50) {
        const logs = await client.getContractEvents({ address, abi: payLinkAbi, eventName: 'PaymentCompleted', args: { requestId: ids.slice(i, i + 50) }, fromBlock, toBlock })
        out.push(...logs.map((l) => toPaymentRecord(l as unknown as CompletedLog)))
      }
      return out
    },
  )
  return { ...result, items: sortPayments(result.items.filter((p) => idSet.has(p.requestId.toLowerCase()))) }
}

/** Payments sent by this wallet. */
export async function fetchPaymentsByPayer(client: PublicClient, payer: Address, head: bigint, target: ChainTarget = activeTarget()): Promise<ScanResult<PaymentRecord>> {
  const address = target.contract
  const result = await incrementalScan<PaymentRecord>(
    target,
    cacheKey(target, 'sent', payer),
    head,
    (p) => p.key,
    async (fromBlock, toBlock) => {
      const logs = await client.getContractEvents({ address, abi: payLinkAbi, eventName: 'PaymentCompleted', args: { payer }, fromBlock, toBlock })
      return logs.map((l) => toPaymentRecord(l as unknown as CompletedLog))
    },
  )
  return { ...result, items: sortPayments(result.items) }
}

/** Current onchain state of one request. Throws ChainReadError when the contract cannot be read. */
export async function readRequestView(client: PublicClient, id: Hex, creation?: CreatedRecord, target: ChainTarget = activeTarget()): Promise<RequestView> {
  const address = target.contract
  try {
    const [request, status, remaining] = await Promise.all([
      client.readContract({ address, abi: payLinkAbi, functionName: 'getRequest', args: [id] }),
      client.readContract({ address, abi: payLinkAbi, functionName: 'requestStatus', args: [id] }),
      client.readContract({ address, abi: payLinkAbi, functionName: 'remainingAmount', args: [id] }),
    ])
    return {
      id,
      request,
      status: status as RequestStatusValue,
      remaining,
      metadata: cachedMetadataFor(id, request.metadataHash),
      creation: creation ? { txHash: creation.txHash, blockNumber: creation.blockNumber } : undefined,
    }
  } catch (err) {
    throw new ChainReadError(`Could not read request ${id.slice(0, 10)}… from the PayLink contract`, err)
  }
}

/** Reads many requests with bounded concurrency. */
export async function readRequestViews(client: PublicClient, created: CreatedRecord[], target: ChainTarget = activeTarget()): Promise<RequestView[]> {
  const out: RequestView[] = []
  for (let i = 0; i < created.length; i += 8) {
    out.push(...(await Promise.all(created.slice(i, i + 8).map((c) => readRequestView(client, c.id, c, target)))))
  }
  return out.sort((a, b) => (b.request.createdAt > a.request.createdAt ? 1 : b.request.createdAt < a.request.createdAt ? -1 : 0))
}
