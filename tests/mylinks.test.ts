import './setup-env'
import { storage } from './browser-shim'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { keccak256, toBytes, type Address, type Hash, type PublicClient } from 'viem'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import { ApiError, api } from '../src/lib/api'
import { fetchCreatedRequests, fetchPaymentsByPayer, fetchPaymentsForRequests, readRequestView, readRequestViews, type ChainTarget } from '../src/lib/chainData'
import { metadataHash } from '../src/lib/metadata'
import { cacheMetadata } from '../src/lib/metadataCache'
import { startChain, type Chain } from './harness'

const U = 1_000_000n
const ZERO = '0x0000000000000000000000000000000000000000' as const

let chain: Chain
let target: ChainTarget
let token: Address
let mA: Address
let mB: Address
let payerAddr: Address
const ids: { a: Hash[]; b: Hash[] } = { a: [], b: [] }

async function create(index: number, amount: bigint, hash = keccak256(toBytes('x'))) {
  const w = chain.wallet(index)
  const h = await w.writeContract({
    address: target.contract,
    abi: payLinkAbi,
    functionName: 'createRequest',
    args: [{ recipient: ZERO, token, amount, minPayment: 0n, maxPayment: 0n, totalCap: 0n, expiresAt: 0n, allowPartial: false, singlePayment: false, metadataHash: hash }],
  })
  const receipt = await chain.client.waitForTransactionReceipt({ hash: h })
  return receipt.logs.filter((l) => l.address.toLowerCase() === target.contract.toLowerCase()).map((l) => l.topics[1]).find(Boolean) as Hash
}

const head = () => chain.client.getBlockNumber({ cacheTime: 0 })

beforeAll(async () => {
  chain = await startChain(8547)
  token = await chain.deployToken('Test USD', 'TUSD', 6)
  const payLink = await chain.deployPayLink(chain.wallet(0).account.address, [token])
  target = { contract: payLink, chainId: 5042002, deployBlock: 0n }
  mA = chain.wallet(1).account.address
  mB = chain.wallet(3).account.address
  payerAddr = chain.wallet(2).account.address
  await chain.wallet(0).writeContract({ address: token, abi: chain.mockAbi, functionName: 'mint', args: [payerAddr, 1000n * U] })
  ids.a.push(await create(1, 10n * U, metadataHash({ title: 'Invoice A', description: 'first' })))
  ids.a.push(await create(1, 20n * U))
  ids.b.push(await create(3, 5n * U))
}, 60_000)

afterAll(() => chain.stop())

describe('My Links data (chain-first, no backend)', () => {
  test('lists exactly the connected wallet\'s links and never another wallet\'s', async () => {
    storage.clear()
    const a = await fetchCreatedRequests(chain.client, mA, await head(), target)
    const b = await fetchCreatedRequests(chain.client, mB, await head(), target)
    expect(a.items.map((i) => i.id.toLowerCase()).sort()).toEqual([...ids.a].map((i) => i.toLowerCase()).sort())
    expect(b.items.map((i) => i.id.toLowerCase())).toEqual([ids.b[0].toLowerCase()])
  })

  test('address casing does not change the result', async () => {
    storage.clear()
    const lower = await fetchCreatedRequests(chain.client, mA.toLowerCase() as Address, await head(), target)
    expect(lower.items.length).toBe(2)
  })

  test('a newly created link appears immediately and the cache keeps earlier ones', async () => {
    storage.clear()
    const first = await fetchCreatedRequests(chain.client, mA, await head(), target)
    expect(first.items.length).toBe(2)
    ids.a.push(await create(1, 30n * U))
    const second = await fetchCreatedRequests(chain.client, mA, await head(), target)
    expect(second.items.length).toBe(3)
    // "refresh the browser": a fresh call reads the persisted scan cache and still returns everything
    const keys = [...storage.keys()].filter((k) => k.includes(':created:'))
    expect(keys.length).toBe(1)
    const third = await fetchCreatedRequests(chain.client, mA, await head(), target)
    expect(third.items.length).toBe(3)
  })

  test('a different wallet gets its own cache and records', async () => {
    const b = await fetchCreatedRequests(chain.client, mB, await head(), target)
    expect(b.items.length).toBe(1)
    expect([...storage.keys()].filter((k) => k.includes(':created:')).length).toBe(2)
  })

  test('onchain state matches what was created', async () => {
    const created = await fetchCreatedRequests(chain.client, mA, await head(), target)
    const views = await readRequestViews(chain.client, created.items, target)
    expect(views.length).toBe(3)
    for (const v of views) {
      expect(v.request.merchant.toLowerCase()).toBe(mA.toLowerCase())
      expect(v.status).toBe(1)
      expect(v.request.token.toLowerCase()).toBe(token.toLowerCase())
      expect(v.creation?.txHash).toBeTruthy()
    }
    expect(views.map((v) => v.request.amount).sort()).toEqual([10n * U, 20n * U, 30n * U].sort())
  })

  test('titles are used only when they match the onchain hash', async () => {
    const id = ids.a[0]
    cacheMetadata(id, { title: 'Invoice A', description: 'first' })
    expect((await readRequestView(chain.client, id, undefined, target)).metadata?.title).toBe('Invoice A')
    cacheMetadata(id, { title: 'Tampered', description: 'first' })
    expect((await readRequestView(chain.client, id, undefined, target)).metadata).toBe(null)
  })

  test('payments are attributed to the right wallet', async () => {
    const w = chain.wallet(2)
    await w.writeContract({ address: token, abi: chain.mockAbi, functionName: 'approve', args: [target.contract, 10n * U] }).then((h) => chain.client.waitForTransactionReceipt({ hash: h }))
    const paid = await w.writeContract({ address: target.contract, abi: payLinkAbi, functionName: 'pay', args: [ids.a[0], 10n * U] })
    await chain.client.waitForTransactionReceipt({ hash: paid })
    const h = await head()
    const forA = await fetchPaymentsForRequests(chain.client, ids.a, mA, h, target)
    const forB = await fetchPaymentsForRequests(chain.client, ids.b, mB, h, target)
    const sent = await fetchPaymentsByPayer(chain.client, payerAddr, h, target)
    expect(forA.items.length).toBe(1)
    expect(forA.items[0].amount).toBe((10n * U).toString())
    expect(forB.items.length).toBe(0)
    expect(sent.items.length).toBe(1)
  })
})

describe('failure recovery', () => {
  test('an RPC that rejects wide log ranges is handled by narrowing the range', async () => {
    storage.clear()
    await chain.raw('anvil_mine', ['0x4b0']) // 1200 more blocks so the scan needs more than one range
    const limited = {
      ...chain.client,
      getContractEvents: (p: { fromBlock: bigint; toBlock: bigint }) => {
        if (p.toBlock - p.fromBlock > 1000n) throw new Error('block range too large')
        return (chain.client.getContractEvents as (x: unknown) => Promise<unknown>)(p)
      },
    } as unknown as PublicClient
    const res = await fetchCreatedRequests(limited, mA, await head(), target)
    expect(res.items.length).toBe(3)
  })

  test('an RPC that always fails surfaces a clear error instead of an empty list', async () => {
    storage.clear()
    const broken = { ...chain.client, getContractEvents: () => { throw new Error('boom') } } as unknown as PublicClient
    await expect(fetchCreatedRequests(broken, mA, await head(), target)).rejects.toThrow('RPC rejected')
  })

  test('a backend that answers with a web page is reported as not configured, not as data', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (() => Promise.resolve(new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))) as typeof fetch
    try {
      await expect(api.merchantRequests(mA)).rejects.toThrow('No PayLink backend')
      globalThis.fetch = (() => Promise.reject(new TypeError('network down'))) as typeof fetch
      try {
        await api.health()
        throw new Error('should have thrown')
      } catch (err) {
        expect(err instanceof ApiError && err.code).toBe('unreachable')
      }
    } finally {
      globalThis.fetch = original
    }
  })
})

describe('immediate visibility', () => {
  test('a just-created link is listed from the local cache even before a scan sees it', async () => {
    const { rememberCreated } = await import('../src/lib/chainData')
    storage.clear()
    const fresh = await create(1, 40n * U)
    rememberCreated(mA, { id: fresh, txHash: `0x${'11'.repeat(32)}`, blockNumber: '5' }, target)
    // scan from a head BEFORE the link existed (a lagging node): the remembered record must still be there
    const res = await fetchCreatedRequests(chain.client, mA, 3n, target)
    expect(res.items.some((i) => i.id.toLowerCase() === fresh.toLowerCase())).toBe(true)
  })
})
