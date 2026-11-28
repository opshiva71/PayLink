import { useQuery } from '@tanstack/react-query'
import type { Address, Hex, PublicClient } from 'viem'
import { useAccount, usePublicClient } from 'wagmi'
import { ACTIVE_NETWORK } from '@/config/network'
import { ApiError, api, type PaymentRecord, type RequestView } from '@/lib/api'
import { fetchCreatedRequests, fetchPaymentsByPayer, fetchPaymentsForRequests, readRequestView, readRequestViews } from '@/lib/chainData'
import { metadataHash } from '@/lib/metadata'
import { cacheMetadata } from '@/lib/metadataCache'

const POLL_MS = 15_000

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'The PayLink backend is unavailable')

function useChain() {
  const { address } = useAccount()
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })
  const ready = Boolean(address && client && ACTIVE_NETWORK.payLinkAddress)
  return { address, wallet: address?.toLowerCase(), client: client as PublicClient | undefined, ready }
}

/** Fills in titles from the backend when it is reachable. Text is only accepted if it hashes to the onchain value. */
function applyBackendMetadata(views: RequestView[], remote: Map<Hex, { title: string; description: string }>): RequestView[] {
  return views.map((v) => {
    if (v.metadata) return v
    const meta = remote.get(v.id)
    if (!meta || metadataHash(meta).toLowerCase() !== v.request.metadataHash.toLowerCase()) return v
    cacheMetadata(v.id, meta)
    return { ...v, metadata: { title: meta.title, description: meta.description } }
  })
}

export interface MerchantRequests {
  requests: RequestView[]
  /** True when the deployment block is unknown and only a recent window was searched. */
  partialHistory: boolean
  /** Set when titles could not be loaded from the backend. The links themselves still load from the blockchain. */
  backendError: string | null
}

/** Links created by the connected wallet. Source of truth: the PayLink contract (events + getRequest). */
export function useMerchantRequests() {
  const { address, wallet, client, ready } = useChain()
  return useQuery<MerchantRequests>({
    queryKey: ['merchant-requests', wallet, ACTIVE_NETWORK.chainId, ACTIVE_NETWORK.payLinkAddress],
    enabled: ready,
    refetchInterval: POLL_MS,
    retry: 1,
    queryFn: async () => {
      const head = await client!.getBlockNumber({ cacheTime: 0 })
      const created = await fetchCreatedRequests(client!, address as Address, head)
      let requests = await readRequestViews(client!, created.items)
      let backendError: string | null = null
      if (requests.some((r) => !r.metadata)) {
        try {
          const remote = await api.merchantRequests(address as Address)
          requests = applyBackendMetadata(requests, new Map(remote.requests.flatMap((r) => (r.metadata ? [[r.id, r.metadata] as const] : []))))
        } catch (err) {
          backendError = errorText(err)
        }
      }
      return { requests, partialHistory: created.partialHistory, backendError }
    },
  })
}

export interface PaymentsData {
  payments: PaymentRecord[]
  partialHistory: boolean
}

/** Payments received on the connected wallet's links, read from PaymentCompleted events. */
export function useMerchantPayments() {
  const { address, wallet, client, ready } = useChain()
  return useQuery<PaymentsData>({
    queryKey: ['merchant-payments', wallet, ACTIVE_NETWORK.chainId, ACTIVE_NETWORK.payLinkAddress],
    enabled: ready,
    refetchInterval: POLL_MS,
    retry: 1,
    queryFn: async () => {
      const head = await client!.getBlockNumber({ cacheTime: 0 })
      const created = await fetchCreatedRequests(client!, address as Address, head)
      const paid = await fetchPaymentsForRequests(client!, created.items.map((c) => c.id), address as string, head)
      return { payments: paid.items, partialHistory: created.partialHistory || paid.partialHistory }
    },
  })
}

/** Payments sent by the connected wallet. */
export function usePayerPayments() {
  const { address, wallet, client, ready } = useChain()
  return useQuery<PaymentsData>({
    queryKey: ['payer-payments', wallet, ACTIVE_NETWORK.chainId, ACTIVE_NETWORK.payLinkAddress],
    enabled: ready,
    refetchInterval: POLL_MS,
    retry: 1,
    queryFn: async () => {
      const head = await client!.getBlockNumber({ cacheTime: 0 })
      const sent = await fetchPaymentsByPayer(client!, address as Address, head)
      return { payments: sent.items, partialHistory: sent.partialHistory }
    },
  })
}

export interface RequestDetail extends RequestView {
  payments: PaymentRecord[]
  backendError: string | null
}

/** One link: onchain state and payments from the contract, title from cache or backend. */
export function useRequestDetail(id: Hex | null) {
  const { client } = useChain()
  const enabled = Boolean(id && client && ACTIVE_NETWORK.payLinkAddress)
  return useQuery<RequestDetail>({
    queryKey: ['request', id, ACTIVE_NETWORK.chainId, ACTIVE_NETWORK.payLinkAddress],
    enabled,
    refetchInterval: 10_000,
    retry: 1,
    queryFn: async () => {
      const head = await client!.getBlockNumber({ cacheTime: 0 })
      let view = await readRequestView(client!, id!)
      const paid = await fetchPaymentsForRequests(client!, [id!], `req:${id}`, head)
      let backendError: string | null = null
      let metadataHidden: boolean | undefined
      try {
        const remote = await api.request(id!)
        metadataHidden = remote.metadataHidden
        if (!view.metadata && remote.metadata) view = applyBackendMetadata([view], new Map([[id!, remote.metadata]]))[0]
      } catch (err) {
        if (!view.metadata) backendError = errorText(err)
      }
      return { ...view, metadataHidden, payments: paid.items, backendError }
    },
  })
}
