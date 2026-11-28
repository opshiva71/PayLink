import { formatUnits } from 'viem'
import type { PaymentRecord, RequestView } from '@/lib/api'

/** Totals per token address (lowercase). Different assets are never summed together. */
export function totalsByToken(payments: PaymentRecord[]): Map<string, bigint> {
  const totals = new Map<string, bigint>()
  for (const p of payments) {
    const key = p.token.toLowerCase()
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(p.amount))
  }
  return totals
}

export const uniquePayers = (payments: PaymentRecord[]) => new Set(payments.map((p) => p.payer.toLowerCase())).size

export interface DayBucket {
  label: string
  start: number
  value: bigint
  count: number
}

/** Last `days` UTC days of received volume for one token. */
export function dailyVolume(payments: PaymentRecord[], token: string, days = 14, nowMs = Date.now()): DayBucket[] {
  const dayMs = 86_400_000
  const todayStart = Math.floor(nowMs / dayMs) * dayMs
  const buckets: DayBucket[] = []
  for (let i = days - 1; i >= 0; i--) {
    const start = todayStart - i * dayMs
    buckets.push({ start, label: new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }), value: 0n, count: 0 })
  }
  for (const p of payments) {
    if (p.token.toLowerCase() !== token.toLowerCase()) continue
    const ms = p.timestamp * 1000
    const bucket = buckets.find((b) => ms >= b.start && ms < b.start + dayMs)
    if (bucket) {
      bucket.value += BigInt(p.amount)
      bucket.count += 1
    }
  }
  return buckets
}

export function statusCounts(requests: RequestView[]): Record<number, number> {
  const counts: Record<number, number> = {}
  for (const r of requests) counts[r.status] = (counts[r.status] ?? 0) + 1
  return counts
}

export function csvEscape(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value // neutralise spreadsheet formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function paymentsToCsv(payments: PaymentRecord[], symbolFor: (token: string) => { symbol: string; decimals: number } | undefined, titleFor: (id: string) => string): string {
  const rows = [['time_utc', 'link', 'payer', 'recipient', 'asset', 'amount', 'tx_hash', 'receipt_id']]
  for (const p of payments) {
    const t = symbolFor(p.token)
    const amount = t ? formatUnits(BigInt(p.amount), t.decimals) : p.amount
    rows.push([new Date(p.timestamp * 1000).toISOString(), titleFor(p.requestId), p.payer, p.recipient, t?.symbol ?? p.token, amount, p.txHash, p.receiptId])
  }
  return rows.map((r) => r.map(csvEscape).join(',')).join('\n')
}
