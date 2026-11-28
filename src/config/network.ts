import { isAddress, type Address } from 'viem'
import { arc, arcTestnet } from 'viem/chains'
import { contractAddressProblem } from './separation'
import { buildAddressExplorerUrl, buildTxExplorerUrl, requireChain } from '@/onchain-facts'

export type AppChainId = typeof arc.id | typeof arcTestnet.id

export interface AppNetwork {
  key: 'arc-testnet' | 'arc-mainnet'
  name: string
  chainId: AppChainId
  isTestnet: boolean
  /**
   * Real payments stay disabled on any network that has not been independently verified.
   * On mainnet this is true only when a contract address is configured AND VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED=true.
   */
  paymentsEnabled: boolean
  /** Undefined until the contract is actually deployed on this network. Never invented. */
  payLinkAddress?: Address
  deployBlock?: bigint
  rpcUrl: string
  explorerBase: string
  /** Set when the configured address is unusable (for example it equals a token address). Payments stay blocked. */
  configError?: string
}

const asAddress = (value: string | undefined): Address | undefined =>
  value && isAddress(value) ? (value) : undefined

const asBlock = (value: string | undefined): bigint | undefined =>
  value && /^\d+$/.test(value) ? BigInt(value) : undefined

const rawMainnetAddress = asAddress(import.meta.env.VITE_PAYLINK_MAINNET_ADDRESS)
const mainnetProblem = rawMainnetAddress ? contractAddressProblem(rawMainnetAddress, arc.id) : null
// An unusable address is dropped, so nothing in the app can ever talk to it. Never replaced with a guess.
const mainnetAddress = mainnetProblem ? undefined : rawMainnetAddress
const rawTestnetAddress = asAddress(import.meta.env.VITE_PAYLINK_TESTNET_ADDRESS)
const testnetProblem = rawTestnetAddress ? contractAddressProblem(rawTestnetAddress, arcTestnet.id) : null

export const NETWORKS: Record<AppNetwork['key'], AppNetwork> = {
  'arc-testnet': {
    key: 'arc-testnet',
    name: requireChain(arcTestnet.id).name,
    chainId: arcTestnet.id,
    isTestnet: true,
    paymentsEnabled: true,
    payLinkAddress: testnetProblem ? undefined : rawTestnetAddress,
    deployBlock: asBlock(import.meta.env.VITE_PAYLINK_TESTNET_DEPLOY_BLOCK),
    rpcUrl: requireChain(arcTestnet.id).rpcUrls[0],
    explorerBase: requireChain(arcTestnet.id).explorerBase,
    configError: testnetProblem ? `VITE_PAYLINK_TESTNET_ADDRESS ${testnetProblem}.` : undefined,
  },
  /** The address stays empty until a mainnet deployment has actually happened and been independently reviewed. */
  'arc-mainnet': {
    key: 'arc-mainnet',
    name: requireChain(arc.id).name,
    chainId: arc.id,
    isTestnet: false,
    paymentsEnabled: Boolean(mainnetAddress) && import.meta.env.VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED === 'true',
    payLinkAddress: mainnetAddress,
    deployBlock: asBlock(import.meta.env.VITE_PAYLINK_MAINNET_DEPLOY_BLOCK),
    rpcUrl: requireChain(arc.id).rpcUrls[0],
    explorerBase: requireChain(arc.id).explorerBase,
    configError: mainnetProblem ? `VITE_PAYLINK_MAINNET_ADDRESS ${mainnetProblem}.` : undefined,
  },
}

/** Which network the app talks to. Testnet unless VITE_PAYLINK_NETWORK=arc-mainnet is set. */
export const ACTIVE_NETWORK: AppNetwork = import.meta.env.VITE_PAYLINK_NETWORK === 'arc-mainnet' ? NETWORKS['arc-mainnet'] : NETWORKS['arc-testnet']

export const explorerTxUrl = (hash: string) => buildTxExplorerUrl(ACTIVE_NETWORK.chainId, hash)
export const explorerAddressUrl = (address: string) => buildAddressExplorerUrl(ACTIVE_NETWORK.chainId, address)

/** The contract address for the active network, or a thrown error when PayLink is not deployed there. */
export function requirePayLinkAddress(): Address {
  if (!ACTIVE_NETWORK.payLinkAddress) throw new Error(`PayLink is not deployed on ${ACTIVE_NETWORK.name}`)
  return ACTIVE_NETWORK.payLinkAddress
}

/** Why payments are blocked on the active network, or null when they are allowed. */
export function paymentsBlockedReason(): string | null {
  if (ACTIVE_NETWORK.configError) return ACTIVE_NETWORK.configError
  if (!ACTIVE_NETWORK.payLinkAddress) return `PayLink is not deployed on ${ACTIVE_NETWORK.name}.`
  if (!ACTIVE_NETWORK.paymentsEnabled) return `Real payments are disabled on ${ACTIVE_NETWORK.name} until the deployment has been independently verified.`
  return null
}
