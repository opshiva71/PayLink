import type { Address, Hex } from 'viem'

export const RequestStatus = { None: 0, Active: 1, Completed: 2, Expired: 3, Cancelled: 4 } as const
export type RequestStatusValue = (typeof RequestStatus)[keyof typeof RequestStatus]

export interface LinkMeta {
  title: string
  description: string
  createdAt?: number
}

/** A payment confirmed against a successful receipt and a PaymentCompleted event. Amounts are raw base units. */
export interface PaymentRecord {
  key: string
  txHash: Hex
  logIndex: number
  blockNumber: string
  receiptId: string
  requestId: Hex
  payer: Address
  recipient: Address
  token: Address
  amount: string
  totalPaid: string
  requestCompleted: boolean
  timestamp: number
  verifiedAt: number
  source: 'verify' | 'indexer'
}

export interface RequestData {
  merchant: Address
  recipient: Address
  token: Address
  tokenDecimals: number
  amount: bigint
  minPayment: bigint
  maxPayment: bigint
  totalCap: bigint
  totalPaid: bigint
  createdAt: bigint
  expiresAt: bigint
  paymentCount: number
  allowPartial: boolean
  singlePayment: boolean
  cancelled: boolean
  completed: boolean
  metadataHash: Hex
}

export interface RequestView {
  id: Hex
  /** Creation transaction, when known (read from the PaymentRequestCreated event). */
  creation?: { txHash: Hex; blockNumber: string }
  request: RequestData
  status: RequestStatusValue
  remaining: bigint
  metadata: LinkMeta | null
  /** True when the creator has hidden the public title and description. */
  metadataHidden?: boolean
  payments?: PaymentRecord[]
}

export interface IndexerInfo {
  running: boolean
  startedFrom: string | null
  lastScannedBlock: string | null
  headBlock: string | null
  blocksBehind: string | null
  lastError: string | null
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message)
  }
}

/** Defaults to the same-origin /api proxy. Set VITE_API_BASE to a hosted PayLink backend URL for static deployments. */
const API_BASE = (import.meta.env.VITE_API_BASE ?? '/api').replace(/\/+$/, '')

const TIMEOUT_MS = 15_000

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal })
  } catch (err) {
    throw err instanceof DOMException && err.name === 'AbortError'
      ? new ApiError('The PayLink backend took too long to respond', 0, 'timeout')
      : new ApiError('The PayLink backend is unreachable', 0, 'unreachable')
  } finally {
    clearTimeout(timer)
  }
  // A static host that rewrites unknown paths to index.html answers /api/* with HTML. That is not a backend reply.
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
    throw new ApiError('No PayLink backend is configured at this address (the server replied with a web page, not data)', res.status, 'invalid_response')
  }
  const body = (await res.json().catch(() => null)) as ({ error?: string; code?: string } & T) | null
  if (!body) throw new ApiError('The PayLink backend returned unreadable data', res.status, 'invalid_response')
  if (!res.ok && res.status !== 202) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status, body.code)
  if (res.status === 202) throw new ApiError(body.error ?? 'Still pending', 202, body.code ?? 'pending')
  return body
}

type RawRequest = Record<string, unknown>
const big = (v: unknown) => BigInt(v as string)

/** The backend serializes bigints as strings; convert them back so UI math is exact. */
export function normalizeRequestView(raw: {
  id: Hex
  request: RawRequest
  status: number
  remaining: string
  metadata: LinkMeta | null
  metadataHidden?: boolean
  payments?: PaymentRecord[]
}): RequestView {
  const r = raw.request
  return {
    id: raw.id,
    status: raw.status as RequestStatusValue,
    remaining: big(raw.remaining),
    metadata: raw.metadata,
    metadataHidden: raw.metadataHidden,
    payments: raw.payments,
    request: {
      merchant: r.merchant as Address,
      recipient: r.recipient as Address,
      token: r.token as Address,
      tokenDecimals: Number(r.tokenDecimals),
      amount: big(r.amount),
      minPayment: big(r.minPayment),
      maxPayment: big(r.maxPayment),
      totalCap: big(r.totalCap),
      totalPaid: big(r.totalPaid),
      createdAt: big(r.createdAt),
      expiresAt: big(r.expiresAt),
      paymentCount: Number(r.paymentCount),
      allowPartial: Boolean(r.allowPartial),
      singlePayment: Boolean(r.singlePayment),
      cancelled: Boolean(r.cancelled),
      completed: Boolean(r.completed),
      metadataHash: r.metadataHash as Hex,
    },
  }
}

export const api = {
  health: () => call<{ ok: boolean; chainId: number; contract: Address; indexer: IndexerInfo }>('/health'),
  request: async (id: Hex) => normalizeRequestView(await call<Parameters<typeof normalizeRequestView>[0]>(`/requests/${id}`)),
  saveMetadata: (id: Hex, meta: LinkMeta) =>
    call<{ ok: boolean }>(`/requests/${id}/metadata`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: meta.title, description: meta.description }),
    }),
  merchantRequests: async (address: Address) => {
    const res = await call<{ requests: Parameters<typeof normalizeRequestView>[0][]; indexer: IndexerInfo }>(`/merchants/${address}/requests`)
    return { requests: res.requests.map(normalizeRequestView), indexer: res.indexer }
  },
  merchantPayments: (address: Address) => call<{ payments: PaymentRecord[]; indexer: IndexerInfo }>(`/merchants/${address}/payments`),
  payerPayments: (address: Address) => call<{ payments: PaymentRecord[]; indexer: IndexerInfo }>(`/payers/${address}/payments`),
  paymentsByTx: (hash: Hex) => call<{ payments: PaymentRecord[] }>(`/payments/tx/${hash}`),
  /**
   * Asks the backend to verify a transaction against the chain. Resolves only for a verified payment; throws otherwise.
   * `expect` states the payment the browser believes it made; the backend refuses if the chain disagrees.
   */
  verify: (txHash: Hex, expect?: { requestId?: Hex; payer?: Address; recipient?: Address; token?: Address; amount?: string }) =>
    call<{ verified: true; payments: PaymentRecord[] }>('/payments/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ txHash, expect }),
    }),
  /** Receipt(s) for a verified transaction, with the public link title when the creator allows it. */
  receipt: (hash: Hex) => call<{ receipts: { payment: PaymentRecord; title: string | null; description: string | null }[] }>(`/receipts/${hash}`),
  /** Hide or show a link's public details. Requires a wallet signature from the link creator. */
  setVisibility: (id: Hex, visible: boolean, auth: { issuedAt: number; signature: Hex }) =>
    call<{ ok: boolean; visible: boolean }>(`/requests/${id}/metadata`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visible, auth }),
    }),
}
