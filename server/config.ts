import { isAddress, type Address } from 'viem'
import { getChain } from '../src/onchain-facts'
import { contractAddressProblem } from '../src/config/separation'

export interface RateLimits {
  /** requests per minute per client IP */
  read: number
  write: number
  verify: number
}

export interface Config {
  port: number
  network: 'arc-testnet' | 'arc-mainnet'
  chainId: number
  /** Chain key used by the sandbox RPC proxy. */
  chainKey: string
  contract: Address | undefined
  deployBlock: bigint | undefined
  rpcUrl: string
  rpcViaProxy: boolean
  /** postgres://… in production, or sqlite://path for local development. */
  databaseUrl: string
  isPostgres: boolean
  corsOrigins: string[]
  trustProxy: boolean
  production: boolean
  runIndexer: boolean
  serveStatic: boolean
  staticDir: string
  rateLimits: RateLimits
  /** When the deploy block is unknown, scan only this many recent blocks (never block 0). */
  fallbackLookback: bigint
  logBatch: bigint
  pollIntervalMs: number
  legacyJsonPath: string
}

type Env = Record<string, string | undefined>

const int = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d)
const bool = (v: string | undefined, d: boolean) => (v === undefined || v === '' ? d : v.toLowerCase() === 'true')

/** Reads and validates configuration. Throws with a clear message on an unsafe production setup. */
export function loadConfig(env: Env = process.env): Config {
  const mainnet = env.PAYLINK_NETWORK === 'arc-mainnet'
  const chainId = mainnet ? 5042 : 5042002
  const production = env.NODE_ENV === 'production'

  const rawAddress = (mainnet ? env.VITE_PAYLINK_MAINNET_ADDRESS : env.VITE_PAYLINK_TESTNET_ADDRESS) ?? ''
  const rawBlock = mainnet ? env.VITE_PAYLINK_MAINNET_DEPLOY_BLOCK : env.VITE_PAYLINK_TESTNET_DEPLOY_BLOCK

  const chain = getChain(chainId)
  if (!chain) throw new Error(`Chain ${chainId} missing from onchain-facts`)
  const chainKey = mainnet ? 'Arc' : 'Arc_Testnet'
  const proxyChains = (env.RPC_PROXY_CHAINS ?? '').split(',')
  const viaProxy = Boolean(env.RPC_PROXY_BASE_URL) && proxyChains.includes(chainKey)
  const rpcUrl = viaProxy ? `${env.RPC_PROXY_BASE_URL}/api/rpc/${chainKey}?_rpc_token=${env.RPC_PROXY_TOKEN ?? ''}` : (env.PAYLINK_RPC_URL ?? chain.rpcUrls[0])

  if (rawAddress) {
    const problem = contractAddressProblem(rawAddress, chainId)
    if (problem) throw new Error(`The configured PayLink contract address ${problem}`)
  }

  const databaseUrl = env.DATABASE_URL?.trim() || `sqlite://${env.SQLITE_PATH ?? new URL('./data/paylink.db', import.meta.url).pathname}`
  const isPostgres = /^postgres(ql)?:\/\//.test(databaseUrl)
  const corsOrigins = (env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
  const serveStatic = bool(env.SERVE_STATIC, false)

  if (corsOrigins.includes('*')) throw new Error('CORS_ORIGINS must list explicit origins; "*" is not allowed')
  if (production && !serveStatic && corsOrigins.length === 0) {
    throw new Error('Production needs CORS_ORIGINS (the frontend origin(s), comma separated) or SERVE_STATIC=true')
  }

  return {
    port: int(env.PORT ?? env.PAYLINK_SERVER_PORT, 3001),
    network: mainnet ? 'arc-mainnet' : 'arc-testnet',
    chainId,
    chainKey,
    contract: isAddress(rawAddress) ? (rawAddress as Address) : undefined,
    deployBlock: rawBlock && /^\d+$/.test(rawBlock) ? BigInt(rawBlock) : undefined,
    rpcUrl,
    rpcViaProxy: viaProxy,
    databaseUrl,
    isPostgres,
    corsOrigins,
    trustProxy: bool(env.TRUST_PROXY, false),
    production,
    runIndexer: bool(env.RUN_INDEXER, true),
    serveStatic,
    staticDir: env.STATIC_DIR ?? new URL('../dist', import.meta.url).pathname,
    rateLimits: { read: int(env.RATE_LIMIT_READ, 120), write: int(env.RATE_LIMIT_WRITE, 20), verify: int(env.RATE_LIMIT_VERIFY, 30) },
    fallbackLookback: 5000n,
    logBatch: 2000n,
    pollIntervalMs: 5000,
    legacyJsonPath: new URL(`./data/store-${chainId}.json`, import.meta.url).pathname,
  }
}
