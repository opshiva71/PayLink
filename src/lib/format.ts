import { formatUnits, parseUnits } from 'viem'

/** Format a raw token amount using the decimals the PayLink contract recorded for that token. */
export function formatToken(raw: bigint, decimals: number, maxFraction = 6): string {
  const full = formatUnits(raw, decimals)
  const [whole, frac = ''] = full.split('.')
  const trimmed = frac.replace(/0+$/, '').slice(0, maxFraction)
  const padded = trimmed.length < 2 ? trimmed.padEnd(2, '0') : trimmed
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${withCommas}.${padded}`
}

/** Parse user text into a raw amount. Returns null when invalid or when there are too many decimals. */
export function parseToken(text: string, decimals: number): bigint | null {
  const value = text.trim()
  if (!/^\d*\.?\d*$/.test(value) || value === '' || value === '.') return null
  const [, frac = ''] = value.split('.')
  if (frac.length > decimals) return null
  try {
    return parseUnits(value, decimals)
  } catch {
    return null
  }
}

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`
export const shortHash = (hash: string) => `${hash.slice(0, 10)}…${hash.slice(-6)}`

export function formatDateTime(unixSeconds: number | bigint): string {
  return new Date(Number(unixSeconds) * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function timeUntil(unixSeconds: number | bigint, now = Date.now() / 1000): string {
  const diff = Number(unixSeconds) - now
  if (diff <= 0) return 'expired'
  const days = Math.floor(diff / 86400)
  const hours = Math.floor((diff % 86400) / 3600)
  const mins = Math.floor((diff % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h left`
  if (hours > 0) return `${hours}h ${mins}m left`
  return `${Math.max(mins, 1)}m left`
}

/** Current unix time in seconds. Lives here so components never call Date.now() during render. */
export const unixNow = () => Math.floor(Date.now() / 1000)
