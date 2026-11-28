import './setup-env'
import { SQL } from 'bun'
import { keccak256, toBytes, type Hash, type Hex } from 'viem'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import { createApp } from '../server/app'
import { loadConfig, type Config } from '../server/config'
import { migrate } from '../server/db'
import { Indexer } from '../server/indexer'
import { Repo } from '../server/repo'
import { startChain } from './harness'

export const U = 1_000_000n // 6-decimal token unit
const ZERO = '0x0000000000000000000000000000000000000000' as const

export interface CreateOptions {
  amount?: bigint
  allowPartial?: boolean
  singlePayment?: boolean
  hash?: Hex
  wallet?: number
}

/** A real local chain (anvil), a deployed PayLink + token, an in-memory SQLite database, and the real backend app. */
export async function makeEnv(port: number, overrides: Partial<Config> = {}) {
  const chain = await startChain(port)
  const token = await chain.deployToken('Test USD', 'TUSD', 6)
  const admin = chain.wallet(0)
  const payLink = await chain.deployPayLink(admin.account.address, [token])
  for (const i of [2, 3]) {
    const h = await admin.writeContract({ address: token, abi: chain.mockAbi, functionName: 'mint', args: [chain.wallet(i).account.address, 10_000n * U] })
    await chain.client.waitForTransactionReceipt({ hash: h })
  }

  // TEST_DATABASE_URL (a postgres:// URL) runs the same suite against Postgres; otherwise in-memory SQLite.
  const dbUrl = process.env.TEST_DATABASE_URL ?? 'sqlite://:memory:'
  const db = new SQL(dbUrl)
  await migrate(db, dbUrl.startsWith('postgres'))
  const config: Config = {
    ...loadConfig({
      NODE_ENV: 'test',
      CORS_ORIGINS: 'https://app.example.com',
      VITE_PAYLINK_TESTNET_ADDRESS: payLink,
      VITE_PAYLINK_TESTNET_DEPLOY_BLOCK: '0',
      PAYLINK_RPC_URL: chain.rpc,
    }),
    ...overrides,
  }
  // Deterministic anvil addresses repeat across runs; a random scope keeps persistent (Postgres) test data isolated.
  const scope = dbUrl.startsWith('postgres') ? 10_000 + Math.floor(Math.random() * 1_000_000_000) : config.chainId
  const repo = new Repo(db, scope, payLink)
  const indexer = new Indexer(chain.client, repo, payLink, config)
  const app = createApp({ config, client: chain.client, repo, contract: payLink, indexer })

  async function send(hash: Promise<Hash>) {
    const h = await hash
    return { hash: h, receipt: await chain.client.waitForTransactionReceipt({ hash: h }) }
  }

  /** Creates a request as wallet #1 (the merchant) unless told otherwise. Returns its onchain id. */
  async function createRequest(o: CreateOptions = {}): Promise<Hash> {
    const { receipt } = await send(
      chain.wallet(o.wallet ?? 1).writeContract({
        address: payLink,
        abi: payLinkAbi,
        functionName: 'createRequest',
        args: [{ recipient: ZERO, token, amount: o.amount ?? 10n * U, minPayment: 0n, maxPayment: 0n, totalCap: 0n, expiresAt: 0n, allowPartial: o.allowPartial ?? false, singlePayment: o.singlePayment ?? false, metadataHash: o.hash ?? keccak256(toBytes('x')) }],
      }),
    )
    return receipt.logs.filter((l) => l.address.toLowerCase() === payLink.toLowerCase()).map((l) => l.topics[1]).find(Boolean) as Hash
  }

  /** Approves and pays as wallet #2 (the payer) unless told otherwise. Pass `gas` to force a failing tx to be mined. */
  async function pay(id: Hash, amount: bigint, o: { gas?: bigint; wallet?: number } = {}) {
    const w = chain.wallet(o.wallet ?? 2)
    await send(w.writeContract({ address: token, abi: chain.mockAbi, functionName: 'approve', args: [payLink, amount] }))
    return send(w.writeContract({ address: payLink, abi: payLinkAbi, functionName: 'pay', args: [id, amount], gas: o.gas }))
  }

  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const init: RequestInit = { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers } }
    if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body)
    const res = await app(new Request(`http://t${path}`, init), '203.0.113.9')
    const text = await res.text()
    let json: Record<string, unknown> = {}
    try {
      json = JSON.parse(text) as Record<string, unknown>
    } catch {
      /* non-JSON */
    }
    return { status: res.status, json, headers: res.headers, text }
  }

  return { scope, chain, token, payLink, db, config, repo, indexer, app, send, createRequest, pay, call, merchant: chain.wallet(1), payer: chain.wallet(2), other: chain.wallet(3) }
}

export type Env = Awaited<ReturnType<typeof makeEnv>>
