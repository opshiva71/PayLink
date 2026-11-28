/**
 * Arc Mainnet preflight checker. READ-ONLY: it never sends a transaction and never asks for a key.
 *
 *   bun run preflight:mainnet                   before deploying: checks admin, tokens, build, config
 *   bun run preflight:mainnet -- --post 0xAddr  after deploying: checks the deployed contract
 *   add --offline to skip every network call (config checks only)
 *   add --allow-other-tokens to approve a token that is not in Arc's published stablecoin list (verify it yourself first)
 *
 * Reads PAYLINK_ADMIN, PAYLINK_TOKENS and the VITE_PAYLINK_MAINNET_* values from config/mainnet.env
 * (see config/mainnet.env.template). Exits non-zero if any check fails.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPublicClient, erc20Abi, http, isAddress } from 'viem'
import { arc } from 'viem/chains'
import { contractAddressProblem } from '../src/config/separation'
import { getChain } from '../src/onchain-facts'

const root = resolve(import.meta.dir, '..')
const args = process.argv.slice(2)
const offline = args.includes('--offline')
const allowOtherTokens = args.includes('--allow-other-tokens')
const postIndex = args.indexOf('--post')
const postAddress = postIndex >= 0 ? args[postIndex + 1] : undefined
const SHARED_PLATFORM_WALLET = '0x5B12Ce46C7194aD57d143bC22847224047b1Ef42'
const env = process.env

/**
 * Arc Mainnet stablecoins as published at https://docs.arc.io/arc/references/contract-addresses
 * (read on 2026-10-31). USDC is the ERC-20 interface of the native token, 6 decimals. Re-check the page before you deploy.
 */
const DOCUMENTED_MAINNET_TOKENS: Record<string, string> = {
  '0x3600000000000000000000000000000000000000': 'USDC',
  '0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1': 'EURC',
}

let failed = false
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`)
  if (!ok) failed = true
}
const info = (text: string) => console.log(`INFO  ${text}`)

// 1. Secrets must never live in the mainnet config.
const envFile = resolve(root, 'config/mainnet.env')
if (existsSync(envFile)) {
  const risky = readFileSync(envFile, 'utf8')
    .split('\n')
    .filter((l) => /^\s*[A-Z0-9_]*(PRIVATE|SECRET|MNEMONIC|SEED|PASSWORD|KEY)[A-Z0-9_]*\s*=\s*\S+/.test(l) && !l.trim().startsWith('#'))
  check('no keys or secrets in config/mainnet.env', risky.length === 0, risky.length ? 'remove them: deploy with a keystore instead' : '')
} else {
  info('config/mainnet.env not found (copy config/mainnet.env.template and fill it in)')
}

// 2. Real payments must be off.
check('real mainnet payments are disabled', env.VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED !== 'true', `VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED=${env.VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED ?? '(unset)'}`)

const chain = getChain(arc.id)
if (!chain) throw new Error('Arc Mainnet missing from onchain-facts')
check('Arc Mainnet settings', chain.rpcUrls[0] === 'https://rpc.mainnet.arc.io' && chain.explorerBase === 'https://explorer.arc.io', `chain ${chain.chainId}, ${chain.rpcUrls[0]}`)

const rpc = env.PAYLINK_RPC_URL ?? chain.rpcUrls[0]
const client = offline ? undefined : createPublicClient({ chain: arc, transport: http(rpc) })
if (client) check('RPC reports chain 5042', (await client.getChainId()) === 5042)

if (postAddress) {
  // ---- after deployment ----
  check('contract address is a valid address', isAddress(postAddress))
  const problem = isAddress(postAddress) ? contractAddressProblem(postAddress, arc.id) : 'invalid'
  check('contract address is not a token or protocol address', problem === null, problem ?? '')
  if (env.VITE_PAYLINK_MAINNET_ADDRESS) check('VITE_PAYLINK_MAINNET_ADDRESS matches', env.VITE_PAYLINK_MAINNET_ADDRESS.toLowerCase() === postAddress.toLowerCase())
  else info('VITE_PAYLINK_MAINNET_ADDRESS is still empty. Set it after you have verified the deployment.')
  check('VITE_PAYLINK_MAINNET_DEPLOY_BLOCK is set', /^\d+$/.test(env.VITE_PAYLINK_MAINNET_DEPLOY_BLOCK ?? ''), env.VITE_PAYLINK_MAINNET_DEPLOY_BLOCK ?? '(empty)')
  if (!offline && !failed) {
    const run = spawnSync('bun', ['run', resolve(root, 'scripts/verify-deployment.ts'), postAddress], { env: { ...env, PAYLINK_NETWORK: 'arc-mainnet' }, stdio: 'inherit' })
    check('verify-deployment (bytecode, tokens, roles, paused)', run.status === 0)
  }
} else {
  // ---- before deployment ----
  const admin = env.PAYLINK_ADMIN ?? ''
  const tokens = (env.PAYLINK_TOKENS ?? '').split(',').map((t) => t.trim()).filter(Boolean)
  check('PAYLINK_ADMIN is a valid address', isAddress(admin), admin || '(empty)')
  check('admin is not the shared Arc Studio wallet', admin.toLowerCase() !== SHARED_PLATFORM_WALLET.toLowerCase())
  check('at least one token is listed', tokens.length > 0)
  check('every token is a valid address', tokens.every((t) => isAddress(t)))
  check('no duplicate tokens', new Set(tokens.map((t) => t.toLowerCase())).size === tokens.length)
  check('admin is not a token', !tokens.some((t) => t.toLowerCase() === admin.toLowerCase()))
  for (const token of tokens.filter((t) => isAddress(t))) {
    const name = DOCUMENTED_MAINNET_TOKENS[token.toLowerCase()]
    if (name) check(`token ${token} is Arc's documented ${name}`, true)
    else check(`token ${token} is in Arc's published stablecoin list`, allowOtherTokens, allowOtherTokens ? 'allowed by --allow-other-tokens: verify it yourself' : 'unknown token; re-run with --allow-other-tokens only after verifying it')
  }
  check('PayLink contract address is still empty (nothing deployed yet)', !env.VITE_PAYLINK_MAINNET_ADDRESS, env.VITE_PAYLINK_MAINNET_ADDRESS ?? '')
  const arc = spawnSync('arc-forge', ['--version'], { encoding: 'utf8' })
  if (arc.status === 0) info('arc-forge found. Prefer it for the dry run and the deployment (Arc docs).')
  else info('arc-forge not found. Install Arc Foundry (https://docs.arc.io/arc/tutorials/install-arc-foundry) and use it for the dry run and deployment.')
  check('compiled build exists', existsSync(resolve(root, 'contracts/out/PayLinkPayment.sol/PayLinkPayment.json')), 'run "bun run contracts:build" if missing')
  if (client) {
    for (const token of tokens.filter((t) => isAddress(t))) {
      const code = await client.getCode({ address: token })
      if (!code || code === '0x') {
        check(`token ${token} has contract code`, false)
        continue
      }
      try {
        const [symbol, decimals] = await Promise.all([
          client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
          client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }),
        ])
        check(`token ${symbol} decimals are valid`, decimals >= 1 && decimals <= 18, `${token} decimals=${decimals}`)
      } catch {
        check(`token ${token} answers symbol() and decimals()`, false)
      }
    }
    info('Compare each token address with https://docs.arc.io/arc/references/contract-addresses yourself. This script cannot know which token you intended.')
  }
}

console.log(failed ? '\nPreflight FAILED. Do not deploy or enable payments.' : '\nPreflight passed.')
process.exit(failed ? 1 : 0)
