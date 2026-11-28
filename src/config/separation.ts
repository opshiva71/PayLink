import { isAddress, zeroAddress } from 'viem'
import { EVM_PROTOCOL_CONTRACTS, getChain } from '../onchain-facts'

/**
 * The PayLink contract is its own contract. Its address must never be a token address
 * (USDC) or a Circle protocol contract on the same network. Returns a plain-language reason
 * when the configured address is unusable, otherwise null.
 */
export function contractAddressProblem(address: string, chainId: number): string | null {
  if (!isAddress(address, { strict: false })) return 'is not a valid address'
  const a = address.toLowerCase()
  if (a === zeroAddress) return 'is the zero address'
  const chain = getChain(chainId)
  if (chain?.usdc && chain.usdc.address.toLowerCase() === a) return 'is the USDC token address; the PayLink contract must be its own deployment'
  const kind = chain?.isTestnet ? 'testnet' : 'mainnet'
  const clash = EVM_PROTOCOL_CONTRACTS.find((c) => c.address.toLowerCase() === a && (!c.networkKind || c.networkKind === kind))
  if (clash) return `is the ${clash.protocol} ${clash.name} contract, not a PayLink deployment`
  return null
}
