/**
 * Verifies a PayLinkPayment deployment against the compiled artifact.
 * Checks: RPC chain id, bytecode at the address equals the build, allowlisted tokens and decimals, paused state.
 * Usage: bun run verify:deployment            (reads VITE_PAYLINK_TESTNET_ADDRESS)
 *        bun run verify:deployment 0xAddress  (any address on the selected network)
 *        Set PAYLINK_NETWORK=arc-mainnet to check Arc Mainnet (read-only, sends nothing).
 * Exits non-zero on any mismatch. Prints only what it actually read from the chain.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPublicClient, erc20Abi, http, isAddress } from 'viem'
import { arc, arcTestnet } from 'viem/chains'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import { contractAddressProblem } from '../src/config/separation'
import { getChain } from '../src/onchain-facts'

const root = resolve(import.meta.dir, '..')
const mainnet = process.env.PAYLINK_NETWORK === 'arc-mainnet'
const target = mainnet ? arc : arcTestnet
const arg = process.argv[2] ?? (mainnet ? process.env.VITE_PAYLINK_MAINNET_ADDRESS : process.env.VITE_PAYLINK_TESTNET_ADDRESS)
if (!arg || !isAddress(arg)) {
  console.error('No valid contract address. Pass one, or set VITE_PAYLINK_TESTNET_ADDRESS.')
  process.exit(1)
}

const facts = getChain(target.id)
if (!facts) throw new Error('Chain missing from onchain-facts')
const client = createPublicClient({ chain: target, transport: http(process.env.PAYLINK_RPC_URL ?? facts.rpcUrls[0]) })

const artifactPath = resolve(root, 'contracts/out/PayLinkPayment.sol/PayLinkPayment.json')
if (!existsSync(artifactPath)) {
  console.error('Build artifact missing. Run "bun run contracts:build" first.')
  process.exit(1)
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as { deployedBytecode: { object: string } }

let failed = false
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`)
  if (!ok) failed = true
}

const chainId = await client.getChainId()
check('network', chainId === target.id, `chainId ${chainId}`)

const code = await client.getCode({ address: arg })
check('bytecode matches build', code?.toLowerCase() === artifact.deployedBytecode.object.toLowerCase(), `${code?.length ?? 0} hex chars`)

const tokens = await client.readContract({ address: arg, abi: payLinkAbi, functionName: 'getSupportedTokens' })
check('has approved tokens', tokens.length > 0, `${tokens.length} token(s)`)
for (const t of tokens) {
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address: t.token, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: t.token, abi: erc20Abi, functionName: 'decimals' }),
  ])
  check(`token ${symbol} decimals match`, decimals === t.decimals, `${t.token} contract=${t.decimals} token=${decimals} enabled=${t.enabled}`)
  check(`token ${symbol} is not the PayLink address`, t.token.toLowerCase() !== arg.toLowerCase())
}

const separation = contractAddressProblem(arg, target.id)
check('contract address is not a token or protocol address', separation === null, separation ?? '')

const paused = await client.readContract({ address: arg, abi: payLinkAbi, functionName: 'paused' })
if (mainnet) check('not paused', !paused)
else console.log(`INFO  paused=${paused}`)

// Roles: on mainnet the admin you chose must hold every role, and the shared platform wallet must hold none.
const SHARED = '0x5B12Ce46C7194aD57d143bC22847224047b1Ef42'
const [adminRole, pauserRole, managerRole] = await Promise.all([
  client.readContract({ address: arg, abi: payLinkAbi, functionName: 'DEFAULT_ADMIN_ROLE' }),
  client.readContract({ address: arg, abi: payLinkAbi, functionName: 'PAUSER_ROLE' }),
  client.readContract({ address: arg, abi: payLinkAbi, functionName: 'TOKEN_MANAGER_ROLE' }),
])
const expectedAdmin = process.env.PAYLINK_ADMIN
if (expectedAdmin && isAddress(expectedAdmin)) {
  for (const [name, role] of [['admin', adminRole], ['pauser', pauserRole], ['token manager', managerRole]] as const) {
    const has = await client.readContract({ address: arg, abi: payLinkAbi, functionName: 'hasRole', args: [role, expectedAdmin] })
    check(`PAYLINK_ADMIN holds the ${name} role`, has)
  }
} else if (mainnet) {
  check('PAYLINK_ADMIN is set so roles can be checked', false, 'export PAYLINK_ADMIN=0x... and run again')
}
const sharedIsAdmin = await client.readContract({ address: arg, abi: payLinkAbi, functionName: 'hasRole', args: [adminRole, SHARED] })
if (mainnet) check('shared Arc Studio wallet holds no admin role', !sharedIsAdmin)
else console.log(`INFO  shared platform wallet is admin: ${sharedIsAdmin} (expected on the Studio testnet deployment)`)

process.exit(failed ? 1 : 0)
