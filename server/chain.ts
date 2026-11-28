import { createPublicClient, http, parseEventLogs, type Address, type Hash, type PublicClient } from 'viem'
import { arc, arcTestnet } from 'viem/chains'
import type { PaymentRecord } from '../src/lib/api'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import type { Config } from './config'

export function makeClient(config: Pick<Config, 'chainId' | 'rpcUrl'>): PublicClient {
  return createPublicClient({ chain: config.chainId === arc.id ? arc : arcTestnet, transport: http(config.rpcUrl, { retryCount: 2, timeout: 15_000 }) })
}

export type VerificationCode = 'not_found' | 'reverted' | 'no_event' | 'mismatch' | 'wrong_chain' | 'pending' | 'unexpected'

export class VerificationError extends Error {
  constructor(
    message: string,
    readonly code: VerificationCode,
  ) {
    super(message)
  }
}

/** What the caller believes the payment to be. Every provided field must match the chain, or verification fails. */
export interface Expectation {
  requestId?: string
  payer?: string
  recipient?: string
  token?: string
  amount?: bigint
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Verifies a transaction hash against the chain. Nothing the browser says is trusted.
 * A payment is returned only when:
 *  1. the node is on the expected chain,
 *  2. the receipt exists and succeeded,
 *  3. it contains PaymentCompleted events emitted by THE PayLink contract (address match),
 *  4. the onchain receipt record (getPayment) agrees with every field of the event,
 *  5. the request recorded onchain agrees on recipient and token (so a payment cannot be attributed to a different request),
 *  6. every field the caller expected (request, payer, recipient, token, amount) matches.
 */
export async function verifyPaymentTx(
  client: PublicClient,
  contract: Address,
  chainId: number,
  txHash: Hash,
  opts: { waitMs?: number; expect?: Expectation } = {},
): Promise<PaymentRecord[]> {
  const waitMs = opts.waitMs ?? 0
  if ((await client.getChainId()) !== chainId) throw new VerificationError('RPC is on the wrong network', 'wrong_chain')

  const receipt = await (waitMs > 0
    ? client.waitForTransactionReceipt({ hash: txHash, timeout: waitMs }).catch(() => null)
    : client.getTransactionReceipt({ hash: txHash }).catch(() => null))
  if (!receipt) throw new VerificationError('Transaction receipt not found yet', waitMs > 0 ? 'pending' : 'not_found')
  if (receipt.status !== 'success') throw new VerificationError('Transaction reverted onchain', 'reverted')

  const own = receipt.logs.filter((log) => same(log.address, contract))
  const events = parseEventLogs({ abi: payLinkAbi, eventName: 'PaymentCompleted', logs: own })
  if (events.length === 0) throw new VerificationError('No PayLink payment event in this transaction', 'no_event')

  const block = await client.getBlock({ blockNumber: receipt.blockNumber })
  const records: PaymentRecord[] = []
  for (const ev of events) {
    const [onchain, request] = await Promise.all([
      client.readContract({ address: contract, abi: payLinkAbi, functionName: 'getPayment', args: [ev.args.receiptId], blockNumber: receipt.blockNumber }),
      client.readContract({ address: contract, abi: payLinkAbi, functionName: 'getRequest', args: [ev.args.requestId], blockNumber: receipt.blockNumber }),
    ])
    const consistent =
      same(onchain.requestId, ev.args.requestId) &&
      same(onchain.payer, ev.args.payer) &&
      same(onchain.recipient, ev.args.recipient) &&
      same(onchain.token, ev.args.token) &&
      onchain.amount === ev.args.amount &&
      same(request.recipient, ev.args.recipient) &&
      same(request.token, ev.args.token) &&
      ev.args.amount > 0n
    if (!consistent) throw new VerificationError('Event does not match the onchain records', 'mismatch')

    const e = opts.expect
    if (e) {
      const ok =
        (e.requestId === undefined || same(e.requestId, ev.args.requestId)) &&
        (e.payer === undefined || same(e.payer, ev.args.payer)) &&
        (e.recipient === undefined || same(e.recipient, ev.args.recipient)) &&
        (e.token === undefined || same(e.token, ev.args.token)) &&
        (e.amount === undefined || e.amount === ev.args.amount)
      // With an expectation, ignore unrelated events in the same transaction but require at least one match.
      if (!ok) continue
    }

    records.push({
      key: `${txHash.toLowerCase()}:${ev.logIndex}`,
      txHash: txHash.toLowerCase() as Hash,
      logIndex: ev.logIndex,
      blockNumber: receipt.blockNumber.toString(),
      receiptId: ev.args.receiptId.toString(),
      requestId: ev.args.requestId,
      payer: ev.args.payer,
      recipient: ev.args.recipient,
      token: ev.args.token,
      amount: ev.args.amount.toString(),
      totalPaid: ev.args.totalPaid.toString(),
      requestCompleted: ev.args.requestCompleted,
      timestamp: Number(ev.args.timestamp ?? block.timestamp),
      verifiedAt: Date.now(),
      source: 'verify',
    })
  }
  if (records.length === 0) throw new VerificationError('The transaction does not match the payment you expected', 'unexpected')
  return records
}
