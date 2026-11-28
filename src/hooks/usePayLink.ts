import { useMemo } from 'react'
import { erc20Abi, type Address } from 'viem'
import { useReadContract, useReadContracts } from 'wagmi'
import { ACTIVE_NETWORK } from '@/config/network'
import { payLinkAbi } from '@/contracts/payLinkAbi'

export interface TokenOption {
  address: Address
  decimals: number
  enabled: boolean
  symbol: string
}

export const payLinkContract = () =>
  ({ address: ACTIVE_NETWORK.payLinkAddress as Address, abi: payLinkAbi, chainId: ACTIVE_NETWORK.chainId }) as const

/** Tokens approved in the PayLink contract (read live from the chain, with symbols from each token). */
export function useTokens() {
  const enabled = Boolean(ACTIVE_NETWORK.payLinkAddress)
  const list = useReadContract({ ...payLinkContract(), functionName: 'getSupportedTokens', query: { enabled } })
  const tokens = list.data
  const symbols = useReadContracts({
    contracts: (tokens ?? []).map((t) => ({
      address: t.token,
      abi: erc20Abi,
      functionName: 'symbol' as const,
      chainId: ACTIVE_NETWORK.chainId,
    })),
    query: { enabled: Boolean(tokens?.length) },
  })

  const options = useMemo<TokenOption[]>(
    () =>
      (tokens ?? []).map((t, i) => {
        const s = symbols.data?.[i]
        return {
          address: t.token,
          decimals: t.decimals,
          enabled: t.enabled,
          symbol: s?.status === 'success' ? String(s.result) : '…',
        }
      }),
    [tokens, symbols.data],
  )

  const bySymbolOrAddress = (address?: string) => options.find((o) => o.address.toLowerCase() === address?.toLowerCase())

  return { tokens: options, isLoading: list.isLoading, error: list.error, refetch: list.refetch, find: bySymbolOrAddress }
}
