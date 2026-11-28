import './browser-shim'
import { describe, expect, test } from 'bun:test'
import { csvEscape, dailyVolume, totalsByToken } from '../src/lib/analytics'
import type { PaymentRecord } from '../src/lib/api'
import { parseOnchainError } from '../src/lib/errors'
import { formatToken, parseToken, timeUntil } from '../src/lib/format'
import { metadataHash, validateMetadata } from '../src/lib/metadata'
import { addPending, listPending, removePending } from '../src/lib/pending'

const payment = (over: Partial<PaymentRecord>): PaymentRecord => ({
  key: 'k', txHash: '0x01', logIndex: 0, blockNumber: '1', receiptId: '1', requestId: '0x02', payer: '0x0000000000000000000000000000000000000003',
  recipient: '0x0000000000000000000000000000000000000004', token: '0x0000000000000000000000000000000000000005', amount: '1000000', totalPaid: '1000000',
  requestCompleted: true, timestamp: 1_700_000_000, verifiedAt: 0, source: 'verify', ...over,
})

describe('amounts', () => {
  test('parse and format round-trip using the token decimals', () => {
    expect(parseToken('12.5', 6)).toBe(12_500_000n)
    expect(formatToken(12_500_000n, 6)).toBe('12.50')
    expect(parseToken('0.000001', 6)).toBe(1n)
  })
  test('rejects invalid amounts and excess precision', () => {
    expect(parseToken('1.0000001', 6)).toBe(null)
    expect(parseToken('abc', 6)).toBe(null)
    expect(parseToken('', 6)).toBe(null)
    expect(parseToken('-1', 6)).toBe(null)
  })
  test('expiry countdown', () => {
    expect(timeUntil(100, 200)).toBe('expired')
    expect(timeUntil(200 + 3 * 86400, 200)).toContain('3d')
  })
})

describe('metadata', () => {
  test('hash is stable and sensitive to every field', () => {
    const a = metadataHash({ title: 'A', description: 'b' })
    expect(a).toBe(metadataHash({ title: 'A', description: 'b' }))
    expect(a === metadataHash({ title: 'A', description: 'c' })).toBe(false)
  })
  test('validation limits', () => {
    expect(validateMetadata({ title: '', description: '' })).toBe(null)
    expect(validateMetadata({ title: 'x'.repeat(81), description: '' })).toBe(null)
    expect(validateMetadata({ title: 'ok', description: 'y'.repeat(281) })).toBe(null)
    expect(validateMetadata({ title: 'ok', description: 'fine' })).toEqual({ title: 'ok', description: 'fine' })
  })
})

describe('error messages', () => {
  test('maps contract and wallet errors to plain language', () => {
    expect(parseOnchainError({ code: 4001 })).toBe('Transaction cancelled in wallet.')
    expect(parseOnchainError({ message: 'reverted with custom error TokenNotSupported(0x1)' })).toContain('not approved')
    expect(parseOnchainError({ message: 'PaymentAboveMaximum()' })).toContain('maximum')
    expect(parseOnchainError({ message: 'weird' })).toBe('Something went wrong. Please try again.')
  })
})

describe('analytics', () => {
  test('totals are kept per asset', () => {
    const other = '0x0000000000000000000000000000000000000009'
    const totals = totalsByToken([payment({}), payment({ amount: '500000' }), payment({ token: other })])
    expect(totals.get('0x0000000000000000000000000000000000000005')).toBe(1_500_000n)
    expect(totals.get(other)).toBe(1_000_000n)
  })
  test('daily buckets only include the requested token and window', () => {
    const now = 1_700_000_000_000
    const days = dailyVolume([payment({ timestamp: Math.floor(now / 1000) })], '0x0000000000000000000000000000000000000005', 14, now)
    expect(days.length).toBe(14)
    expect(days[13].value).toBe(1_000_000n)
    expect(dailyVolume([payment({ timestamp: 5 })], '0x0000000000000000000000000000000000000005', 14, now).every((d) => d.value === 0n)).toBe(true)
  })
  test('csv escapes quotes and neutralises spreadsheet formulas', () => {
    expect(csvEscape('a,"b"')).toBe('"a,""b"""')
    expect(csvEscape('=SUM(A1)')).toBe("'=SUM(A1)")
  })
})

describe('transaction recovery store', () => {
  test('pending transactions survive a reload and are removable', () => {
    const tx = `0x${'cd'.repeat(32)}` as const
    addPending({ kind: 'pay', txHash: tx, chainId: 5042002, submittedAt: 1, requestId: `0x${'ef'.repeat(32)}` })
    expect(listPending().some((p) => p.txHash === tx)).toBe(true)
    removePending(tx)
    expect(listPending().some((p) => p.txHash === tx)).toBe(false)
  })
})

describe('network configuration', () => {
  test('Arc Mainnet is selectable but has no address and payments disabled unless explicitly configured', async () => {
    const { NETWORKS, ACTIVE_NETWORK, paymentsBlockedReason } = await import('../src/config/network')
    const main = NETWORKS['arc-mainnet']
    expect(main.chainId).toBe(5042)
    expect(main.rpcUrl).toBe('https://rpc.mainnet.arc.io')
    expect(main.explorerBase).toBe('https://explorer.arc.io')
    expect(main.payLinkAddress).toBe(undefined)
    expect(main.paymentsEnabled).toBe(false)
    expect(ACTIVE_NETWORK.isTestnet).toBe(true)
    expect(paymentsBlockedReason()).toBe(null)
  })
})
