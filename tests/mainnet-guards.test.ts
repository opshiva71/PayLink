import './setup-env'
import { spawnSync } from 'node:child_process'
import { describe, expect, test } from 'bun:test'
import { contractAddressProblem } from '../src/config/separation'
import { loadConfig } from '../server/config'
import { EVM_PROTOCOL_CONTRACTS } from '../src/onchain-facts'

const USDC = '0x3600000000000000000000000000000000000000'
const TESTNET_PAYLINK = '0x35d82a2bac807dcd07f8195747b49fec793cbd1d'
const SOME_TOKEN = '0x1111111111111111111111111111111111111111'
const EURC = '0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1'
const SOME_ADMIN = '0x2222222222222222222222222222222222222222'
const SHARED = '0x5B12Ce46C7194aD57d143bC22847224047b1Ef42'

/** Runs the preflight checker in config-only mode. It makes no network call and needs no key. */
function preflight(extraEnv: Record<string, string>, extraArgs: string[] = []) {
  const env: Record<string, string | undefined> = { ...process.env, VITE_PAYLINK_MAINNET_ADDRESS: '', VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED: '', ...extraEnv }
  const run = spawnSync('bun', ['./scripts/mainnet-preflight.ts', '--offline', ...extraArgs], { env, encoding: 'utf8', cwd: new URL('..', import.meta.url).pathname })
  return { code: run.status, out: `${run.stdout}${run.stderr}` }
}

describe('PayLink address is never a token or protocol address', () => {
  test('USDC is refused on both networks, in any letter case', () => {
    expect(contractAddressProblem(USDC, 5042)).toContain('USDC')
    expect(contractAddressProblem(USDC, 5042002)).toContain('USDC')
    expect(contractAddressProblem(USDC.toUpperCase().replace('0X', '0x'), 5042)).toContain('USDC')
  })

  test('zero address and malformed values are refused', () => {
    expect(contractAddressProblem('0x0000000000000000000000000000000000000000', 5042)).toContain('zero')
    expect(contractAddressProblem('0x1234', 5042)).toContain('not a valid address')
    expect(contractAddressProblem('', 5042)).toContain('not a valid address')
  })

  test('Circle protocol contracts on the same network are refused', () => {
    const cctp = EVM_PROTOCOL_CONTRACTS.find((c) => c.networkKind === 'mainnet')
    if (cctp) expect(contractAddressProblem(cctp.address, 5042)).toContain(cctp.name)
  })

  test('a real deployment address is accepted', () => {
    expect(contractAddressProblem(TESTNET_PAYLINK, 5042002)).toBe(null)
    expect(contractAddressProblem(SOME_TOKEN, 5042)).toBe(null)
  })
})

describe('backend refuses an unsafe contract address', () => {
  const base = { NODE_ENV: 'test', PAYLINK_NETWORK: 'arc-mainnet' }

  test('mainnet with no address is allowed and stays unconfigured', () => {
    const cfg = loadConfig(base)
    expect(cfg.chainId).toBe(5042)
    expect(cfg.contract).toBe(undefined)
  })

  test('mainnet with the USDC address throws', () => {
    expect(() => loadConfig({ ...base, VITE_PAYLINK_MAINNET_ADDRESS: USDC })).toThrow('USDC')
  })

  test('a malformed address throws instead of being ignored', () => {
    expect(() => loadConfig({ ...base, VITE_PAYLINK_MAINNET_ADDRESS: '0xabc' })).toThrow('not a valid address')
  })

  test('mainnet and testnet addresses are read from separate variables', () => {
    const net = loadConfig({ NODE_ENV: 'test', VITE_PAYLINK_TESTNET_ADDRESS: TESTNET_PAYLINK, VITE_PAYLINK_MAINNET_ADDRESS: SOME_TOKEN })
    expect(net.chainId).toBe(5042002)
    expect(net.contract?.toLowerCase()).toBe(TESTNET_PAYLINK)
    const main = loadConfig({ ...base, VITE_PAYLINK_TESTNET_ADDRESS: TESTNET_PAYLINK, VITE_PAYLINK_MAINNET_ADDRESS: SOME_TOKEN })
    expect(main.chainId).toBe(5042)
    expect(main.contract?.toLowerCase()).toBe(SOME_TOKEN)
  })
})

describe('frontend network configuration stays separated', () => {
  function appView(env: Record<string, string>) {
    const code = `import { NETWORKS, ACTIVE_NETWORK, paymentsBlockedReason } from './src/config/network'
      console.log(JSON.stringify({ active: ACTIVE_NETWORK.key, testnet: NETWORKS['arc-testnet'].payLinkAddress ?? null, mainnet: NETWORKS['arc-mainnet'].payLinkAddress ?? null, mainnetPays: NETWORKS['arc-mainnet'].paymentsEnabled, mainnetError: NETWORKS['arc-mainnet'].configError ?? null, reason: paymentsBlockedReason() }))`
    const run = spawnSync('bun', ['-e', code], { env: { ...process.env, VITE_PAYLINK_MAINNET_ADDRESS: '', VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED: '', VITE_PAYLINK_NETWORK: '', ...env }, encoding: 'utf8', cwd: new URL('..', import.meta.url).pathname })
    return JSON.parse(run.stdout.trim().split('\n').pop() ?? '{}') as Record<string, unknown>
  }

  test('default: testnet active, mainnet has no address and payments are off', () => {
    const v = appView({})
    expect(v.active).toBe('arc-testnet')
    expect(v.mainnet).toBe(null)
    expect(v.mainnetPays).toBe(false)
    expect(v.reason).toBe(null) // testnet payments keep working
  })

  test('a mainnet address alone does not enable payments', () => {
    const v = appView({ VITE_PAYLINK_MAINNET_ADDRESS: SOME_TOKEN, VITE_PAYLINK_NETWORK: 'arc-mainnet' })
    expect(v.active).toBe('arc-mainnet')
    expect(v.mainnetPays).toBe(false)
    expect(String(v.reason)).toContain('disabled')
  })

  test('the payments flag without an address enables nothing', () => {
    const v = appView({ VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED: 'true', VITE_PAYLINK_NETWORK: 'arc-mainnet' })
    expect(v.mainnetPays).toBe(false)
    expect(String(v.reason)).toContain('not deployed')
  })

  test('the USDC address is dropped as the mainnet contract and payments stay blocked', () => {
    const v = appView({ VITE_PAYLINK_MAINNET_ADDRESS: USDC, VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED: 'true', VITE_PAYLINK_NETWORK: 'arc-mainnet' })
    expect(v.mainnet).toBe(null)
    expect(v.mainnetPays).toBe(false)
    expect(String(v.mainnetError)).toContain('USDC')
    expect(String(v.reason)).toContain('USDC')
  })

  test('testnet is unaffected by mainnet variables', () => {
    const v = appView({ VITE_PAYLINK_MAINNET_ADDRESS: SOME_TOKEN, VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED: 'true' })
    expect(v.active).toBe('arc-testnet')
    expect(v.reason).toBe(null)
  })
})

describe('mainnet preflight checker (config checks only, no network)', () => {
  const good = { PAYLINK_ADMIN: SOME_ADMIN, PAYLINK_TOKENS: `${USDC},${EURC}` }

  test('only Arc-documented tokens pass unless explicitly allowed', () => {
    expect(preflight({ PAYLINK_ADMIN: SOME_ADMIN, PAYLINK_TOKENS: USDC }).code).toBe(0)
    const unknown = preflight({ PAYLINK_ADMIN: SOME_ADMIN, PAYLINK_TOKENS: `${USDC},${SOME_TOKEN}` })
    expect(unknown.code).toBe(1)
    expect(unknown.out).toContain("published stablecoin list")
    expect(preflight({ PAYLINK_ADMIN: SOME_ADMIN, PAYLINK_TOKENS: `${USDC},${SOME_TOKEN}` }, ['--allow-other-tokens']).code).toBe(0)
  })

  test('passes for a clean configuration', () => {
    const r = preflight(good)
    expect(r.out).toContain('PASS  real mainnet payments are disabled')
    expect(r.out).toContain('Preflight passed')
    expect(r.code).toBe(0)
  })

  test('fails when the admin is the shared platform wallet', () => {
    const r = preflight({ ...good, PAYLINK_ADMIN: SHARED })
    expect(r.out).toContain('FAIL  admin is not the shared Arc Studio wallet')
    expect(r.code).toBe(1)
  })

  test('fails without an admin, without tokens, or with duplicates', () => {
    expect(preflight({ PAYLINK_ADMIN: '', PAYLINK_TOKENS: SOME_TOKEN }).code).toBe(1)
    expect(preflight({ PAYLINK_ADMIN: SOME_ADMIN, PAYLINK_TOKENS: '' }).code).toBe(1)
    const dup = preflight({ PAYLINK_ADMIN: SOME_ADMIN, PAYLINK_TOKENS: `${SOME_TOKEN},${SOME_TOKEN.toUpperCase().replace('0X', '0x')}` })
    expect(dup.out).toContain('FAIL  no duplicate tokens')
    expect(dup.code).toBe(1)
  })

  test('fails if real payments are already enabled', () => {
    const r = preflight({ ...good, VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED: 'true' })
    expect(r.out).toContain('FAIL  real mainnet payments are disabled')
    expect(r.code).toBe(1)
  })

  test('fails before deployment if a contract address is already set', () => {
    const r = preflight({ ...good, VITE_PAYLINK_MAINNET_ADDRESS: SOME_TOKEN })
    expect(r.out).toContain('FAIL  PayLink contract address is still empty')
    expect(r.code).toBe(1)
  })

  test('after deployment, an address equal to USDC fails', () => {
    const r = preflight({ VITE_PAYLINK_MAINNET_DEPLOY_BLOCK: '100' }, ['--post', USDC])
    expect(r.out).toContain('FAIL  contract address is not a token or protocol address')
    expect(r.code).toBe(1)
  })

  test('after deployment, a distinct address with a block number passes the config checks', () => {
    const r = preflight({ VITE_PAYLINK_MAINNET_DEPLOY_BLOCK: '100', VITE_PAYLINK_MAINNET_ADDRESS: SOME_TOKEN }, ['--post', SOME_TOKEN])
    expect(r.out).toContain('PASS  contract address is not a token or protocol address')
    expect(r.out).toContain('PASS  VITE_PAYLINK_MAINNET_DEPLOY_BLOCK is set')
    expect(r.code).toBe(0)
  })
})
