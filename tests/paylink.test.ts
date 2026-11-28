import './setup-env'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { keccak256, toBytes, type Address, type Hash } from 'viem'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import { VerificationError, verifyPaymentTx } from '../server/chain'
import { startChain, type Chain } from './harness'

const CHAIN_ID = 5042002
const U = 1_000_000n // 6-decimal token unit
const ZERO = '0x0000000000000000000000000000000000000000' as const

let chain: Chain
let payLink: Address
let token: Address

const admin = () => chain.wallet(0)
const merchant = () => chain.wallet(1)
const payer = () => chain.wallet(2)

async function send(hash: Promise<Hash>) {
  const h = await hash
  const receipt = await chain.client.waitForTransactionReceipt({ hash: h })
  return { hash: h, receipt }
}

interface CreateOverrides {
  amount?: bigint
  allowPartial?: boolean
  singlePayment?: boolean
  expiresAt?: bigint
  token?: Address
  hash?: `0x${string}`
}

async function createRequest(o: CreateOverrides = {}) {
  const w = merchant()
  const { receipt } = await send(
    w.writeContract({
      address: payLink,
      abi: payLinkAbi,
      functionName: 'createRequest',
      args: [{ recipient: ZERO, token: o.token ?? token, amount: o.amount ?? 10n * U, minPayment: 0n, maxPayment: 0n, totalCap: 0n, expiresAt: o.expiresAt ?? 0n, allowPartial: o.allowPartial ?? false, singlePayment: o.singlePayment ?? false, metadataHash: o.hash ?? keccak256(toBytes('x')) }],
    }),
  )
  const id = receipt.logs
    .filter((l) => l.address.toLowerCase() === payLink.toLowerCase())
    .map((l) => l.topics[1])
    .find(Boolean)
  return id as Hash
}

async function approveAndPay(id: Hash, amount: bigint, opts: { gas?: bigint } = {}) {
  const w = payer()
  await send(w.writeContract({ address: token, abi: chain.mockAbi, functionName: 'approve', args: [payLink, amount] }))
  return send(w.writeContract({ address: payLink, abi: payLinkAbi, functionName: 'pay', args: [id, amount], gas: opts.gas }))
}

beforeAll(async () => {
  chain = await startChain(8546)
  token = await chain.deployToken('Test USD', 'TUSD', 6)
  payLink = await chain.deployPayLink(admin().account.address, [token])
  await send(admin().writeContract({ address: token, abi: chain.mockAbi, functionName: 'mint', args: [payer().account.address, 10_000n * U] }))
}, 60_000)

afterAll(() => chain.stop())

describe('payment request creation', () => {
  test('creates a request with a unique id and records the merchant', async () => {
    const a = await createRequest()
    const b = await createRequest()
    expect(a === b).toBe(false)
    const r = await chain.client.readContract({ address: payLink, abi: payLinkAbi, functionName: 'getRequest', args: [a] })
    expect(r.merchant.toLowerCase()).toBe(merchant().account.address.toLowerCase())
    expect(r.token.toLowerCase()).toBe(token.toLowerCase())
    expect(r.amount).toBe(10n * U)
  })

  test('refuses an unsupported token and an invalid amount', async () => {
    const other = await chain.deployToken('Other', 'OTH', 6)
    await expect(createRequest({ token: other })).rejects.toThrow(/TokenNotSupported/)
    await expect(createRequest({ amount: 5n * U, singlePayment: true })).rejects.toThrow(/InvalidConfig/)
    await expect(createRequest({ expiresAt: 1n })).rejects.toThrow(/InvalidExpiry/)
  })
})

describe('receipt verification (local chain)', () => {
  test('verifies a successful payment from its receipt and event', async () => {
    const id = await createRequest()
    const { hash } = await approveAndPay(id, 10n * U)
    const [rec] = await verifyPaymentTx(chain.client, payLink, CHAIN_ID, hash)
    expect(rec.requestId).toBe(id)
    expect(rec.amount).toBe((10n * U).toString())
    expect(rec.payer.toLowerCase()).toBe(payer().account.address.toLowerCase())
    expect(rec.requestCompleted).toBe(true)
  })

  test('verifies partial payments and completion on the final installment', async () => {
    const id = await createRequest({ amount: 100n * U, allowPartial: true })
    const first = await approveAndPay(id, 30n * U)
    const second = await approveAndPay(id, 70n * U)
    const [a] = await verifyPaymentTx(chain.client, payLink, CHAIN_ID, first.hash)
    const [b] = await verifyPaymentTx(chain.client, payLink, CHAIN_ID, second.hash)
    expect(a.requestCompleted).toBe(false)
    expect(a.totalPaid).toBe((30n * U).toString())
    expect(b.requestCompleted).toBe(true)
    expect(b.totalPaid).toBe((100n * U).toString())
  })

  test('rejects a duplicate payment on a single-payment request, and the failed tx is never verified', async () => {
    const id = await createRequest()
    await approveAndPay(id, 10n * U)
    await expect(chain.client.simulateContract({ address: payLink, abi: payLinkAbi, functionName: 'pay', args: [id, 10n * U], account: payer().account })).rejects.toThrow(/RequestNotActive/)
    const failed = await approveAndPay(id, 10n * U, { gas: 400_000n })
    expect(failed.receipt.status).toBe('reverted')
    await expect(verifyPaymentTx(chain.client, payLink, CHAIN_ID, failed.hash)).rejects.toThrow('reverted')
  })

  test('rejects an expired request', async () => {
    const now = (await chain.client.getBlock()).timestamp
    const id = await createRequest({ expiresAt: now + 60n })
    await chain.increaseTime(120)
    await expect(chain.client.simulateContract({ address: payLink, abi: payLinkAbi, functionName: 'pay', args: [id, 10n * U], account: payer().account })).rejects.toThrow(/RequestNotActive/)
    const failed = await approveAndPay(id, 10n * U, { gas: 400_000n })
    expect(failed.receipt.status).toBe('reverted')
  })

  test('a transaction without a PayLink event is not a payment', async () => {
    const { hash } = await send(payer().writeContract({ address: token, abi: chain.mockAbi, functionName: 'transfer', args: [merchant().account.address, U] }))
    try {
      await verifyPaymentTx(chain.client, payLink, CHAIN_ID, hash)
      throw new Error('should have thrown')
    } catch (err) {
      expect(err instanceof VerificationError && err.code).toBe('no_event')
    }
  })

  test('an unknown hash is not found', async () => {
    try {
      await verifyPaymentTx(chain.client, payLink, CHAIN_ID, `0x${'ab'.repeat(32)}`)
      throw new Error('should have thrown')
    } catch (err) {
      expect(err instanceof VerificationError && err.code).toBe('not_found')
    }
  })

  test('network mismatch is detected', async () => {
    const id = await createRequest()
    const { hash } = await approveAndPay(id, 10n * U)
    try {
      await verifyPaymentTx(chain.client, payLink, 1, hash)
      throw new Error('should have thrown')
    } catch (err) {
      expect(err instanceof VerificationError && err.code).toBe('wrong_chain')
    }
  })
})
