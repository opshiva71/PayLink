import type { Hex } from 'viem'

/**
 * Transactions the user has submitted but whose outcome the app has not yet confirmed.
 * Stored locally so a refresh never loses track of a payment or a link creation.
 * An entry is NOT a payment record: it only tells the app which hash to go and verify.
 */
export interface PendingTx {
  kind: 'pay' | 'create'
  txHash: Hex
  chainId: number
  submittedAt: number
  requestId?: Hex
  title?: string
  description?: string
}

const KEY = 'paylink:pending:v1'

function read(): PendingTx[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as PendingTx[]) : []
  } catch {
    return []
  }
}

const write = (items: PendingTx[]) => {
  localStorage.setItem(KEY, JSON.stringify(items.slice(-25)))
  window.dispatchEvent(new Event('paylink:pending'))
}

export const listPending = (): PendingTx[] => read()

export function addPending(item: PendingTx) {
  write([...read().filter((p) => p.txHash !== item.txHash), item])
}

export function removePending(txHash: Hex) {
  write(read().filter((p) => p.txHash !== txHash))
}

export const clearPending = () => write([])
