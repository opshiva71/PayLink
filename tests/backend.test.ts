import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { metadataHash } from '../src/lib/metadata'
import { makeEnv, U, type Env } from './backend-env'

let env: Env
beforeAll(async () => {
  env = await makeEnv(8551)
}, 60_000)
afterAll(() => env.chain.stop())

describe('server-side payment verification', () => {
  test('verifies from the chain, stores once, and serves a receipt with the public title', async () => {
    const meta = { title: 'Invoice 7', description: 'Design work' }
    const id = await env.createRequest({ hash: metadataHash(meta) })
    expect((await env.call('POST', `/requests/${id}/metadata`, meta)).status).toBe(201)
    const { hash } = await env.pay(id, 10n * U)

    const first = await env.call('POST', '/payments/verify', { txHash: hash })
    expect(first.status).toBe(200)
    expect(first.json.verified).toBe(true)
    const again = await env.call('POST', '/payments/verify', { txHash: hash })
    expect((again.json.payments as unknown[]).length).toBe(1)

    const receipt = await env.call('GET', `/receipts/${hash}`)
    expect(receipt.status).toBe(200)
    const r = (receipt.json.receipts as { payment: { amount: string; requestId: string }; title: string }[])[0]
    expect(r.title).toBe('Invoice 7')
    expect(r.payment.amount).toBe((10n * U).toString())
    expect(r.payment.requestId.toLowerCase()).toBe(id.toLowerCase())
  })

  test('a transaction nobody verified has no receipt', async () => {
    const id = await env.createRequest()
    const { hash } = await env.pay(id, 10n * U)
    const res = await env.call('GET', `/receipts/${hash}`)
    expect(res.status).toBe(404)
    expect(res.json.code).toBe('not_verified')
  })

  test('failed transactions are never verified or stored', async () => {
    const id = await env.createRequest()
    await env.pay(id, 10n * U)
    const failed = await env.pay(id, 10n * U, { gas: 400_000n })
    const res = await env.call('POST', '/payments/verify', { txHash: failed.hash })
    expect(res.status).toBe(422)
    expect(res.json.verified).toBe(false)
    expect((await env.repo.paymentsByTx(failed.hash)).length).toBe(0)
  })

  test('a caller that expects a different payment is refused, even though the transaction is real', async () => {
    const id = await env.createRequest()
    const other = await env.createRequest()
    const { hash } = await env.pay(id, 10n * U)
    const wrongRequest = await env.call('POST', '/payments/verify', { txHash: hash, expect: { requestId: other } })
    expect(wrongRequest.status).toBe(422)
    expect(wrongRequest.json.code).toBe('unexpected')
    const wrongAmount = await env.call('POST', '/payments/verify', { txHash: hash, expect: { amount: (9n * U).toString() } })
    expect(wrongAmount.status).toBe(422)
    const wrongRecipient = await env.call('POST', '/payments/verify', { txHash: hash, expect: { recipient: env.other.account.address } })
    expect(wrongRecipient.status).toBe(422)
    const right = await env.call('POST', '/payments/verify', {
      txHash: hash,
      expect: { requestId: id, amount: (10n * U).toString(), payer: env.payer.account.address, recipient: env.merchant.account.address, token: env.token },
    })
    expect(right.status).toBe(200)
  })

  test('a transaction hash that is not a PayLink payment is rejected', async () => {
    const { hash } = await env.send(env.payer.writeContract({ address: env.token, abi: env.chain.mockAbi, functionName: 'transfer', args: [env.other.account.address, 1n] }))
    const res = await env.call('POST', '/payments/verify', { txHash: hash })
    expect(res.status).toBe(422)
    expect(res.json.code).toBe('no_event')
  })
})

describe('link details across devices', () => {
  test('only text that matches the onchain hash is accepted, and the creator is the onchain merchant', async () => {
    const meta = { title: 'Coffee', description: 'Two flat whites' }
    const id = await env.createRequest({ hash: metadataHash(meta) })
    expect((await env.call('POST', `/requests/${id}/metadata`, { title: 'Forged', description: 'x' })).status).toBe(422)
    const ok = await env.call('POST', `/requests/${id}/metadata`, meta)
    expect(ok.status).toBe(201)
    const again = await env.call('POST', `/requests/${id}/metadata`, { title: 'Coffee', description: 'Two flat whites' })
    expect(again.status).toBe(200)

    const pub = await env.call('GET', `/requests/${id}/metadata`)
    expect(pub.json.title).toBe('Coffee')
    expect((pub.json.creator as string).toLowerCase()).toBe(env.merchant.account.address.toLowerCase())
    const view = await env.call('GET', `/requests/${id}`)
    expect((view.json.metadata as { title: string }).title).toBe('Coffee')
  })

  test('unknown requests and invalid ids are rejected cleanly', async () => {
    expect((await env.call('POST', `/requests/0x${'12'.repeat(32)}/metadata`, { title: 'x', description: '' })).status).toBe(404)
    expect((await env.call('GET', '/requests/0x12')).status).toBe(400)
    expect((await env.call('POST', `/requests/${'0x' + 'ab'.repeat(32)}/metadata`, { title: '', description: '' })).status).toBe(400)
  })

  test('a wallet only sees its own links, with their titles', async () => {
    const a = { title: 'Merchant link', description: '' }
    const idA = await env.createRequest({ hash: metadataHash(a), wallet: 1 })
    await env.call('POST', `/requests/${idA}/metadata`, a)
    const b = { title: 'Other wallet link', description: '' }
    const idB = await env.createRequest({ hash: metadataHash(b), wallet: 3 })
    await env.call('POST', `/requests/${idB}/metadata`, b)

    const mine = await env.call('GET', `/merchants/${env.merchant.account.address}/requests`)
    const ids = (mine.json.requests as { id: string; metadata: { title: string } | null }[]).map((r) => r.id.toLowerCase())
    expect(ids.includes(idA.toLowerCase())).toBe(true)
    expect(ids.includes(idB.toLowerCase())).toBe(false)
    const withTitle = (mine.json.requests as { id: string; metadata: { title: string } | null }[]).find((r) => r.id.toLowerCase() === idA.toLowerCase())
    expect(withTitle?.metadata?.title).toBe('Merchant link')

    const theirs = await env.call('GET', `/merchants/${env.other.account.address.toLowerCase()}/requests`)
    const theirIds = (theirs.json.requests as { id: string }[]).map((r) => r.id.toLowerCase())
    expect(theirIds.includes(idB.toLowerCase())).toBe(true)
    expect(theirIds.includes(idA.toLowerCase())).toBe(false)
  })
})

describe('recovery', () => {
  test('an empty database rebuilds every payment and request from chain events', async () => {
    const { Repo } = await import('../server/repo')
    const { Indexer } = await import('../server/indexer')
    // A fresh scope in the same database stands in for an empty database.
    const repo = new Repo(env.db, env.scope + 1000, env.payLink)
    const indexer = new Indexer(env.chain.client, repo, env.payLink, env.config)
    await indexer.syncOnce()
    const rebuilt = await repo.paymentsByPayer(env.payer.account.address)
    expect(rebuilt.length).toBeGreaterThan(0)
    expect(rebuilt.every((p) => p.source === 'indexer')).toBe(true)
    expect((await repo.requestsByMerchant(env.merchant.account.address)).length).toBeGreaterThan(0)
  })
})
