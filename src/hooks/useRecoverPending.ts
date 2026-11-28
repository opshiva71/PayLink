import { useEffect } from 'react'
import { parseEventLogs } from 'viem'
import { usePublicClient } from 'wagmi'
import { toast } from 'sonner'
import { ACTIVE_NETWORK } from '@/config/network'
import { payLinkAbi } from '@/contracts/payLinkAbi'
import { ApiError, api } from '@/lib/api'
import { cacheMetadata } from '@/lib/metadataCache'
import { listPending, removePending, type PendingTx } from '@/lib/pending'

const FRESH_MS = 20_000
const INTERVAL_MS = 15_000

/**
 * Transaction recovery after a refresh or a closed tab.
 * - create: once the creation receipt succeeded, saves the link's title/description (the backend only
 *   accepts them if they hash to the value recorded onchain).
 * - pay: asks the backend to verify the transaction. Nothing is called "paid" until it does.
 * Entries younger than 20s are left to the page that submitted them.
 */
export function useRecoverPending() {
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })

  useEffect(() => {
    if (!client || !ACTIVE_NETWORK.payLinkAddress) return
    let alive = true

    const recover = async (p: PendingTx) => {
      if (p.chainId !== ACTIVE_NETWORK.chainId) return
      if (p.kind === 'create') {
        const receipt = await client.getTransactionReceipt({ hash: p.txHash }).catch(() => null)
        if (!receipt) return
        if (receipt.status !== 'success') return removePending(p.txHash)
        const own = receipt.logs.filter((l) => l.address.toLowerCase() === ACTIVE_NETWORK.payLinkAddress?.toLowerCase())
        const [created] = parseEventLogs({ abi: payLinkAbi, eventName: 'PaymentRequestCreated', logs: own })
        if (created && p.title) {
          cacheMetadata(created.args.id, { title: p.title, description: p.description ?? '' })
          await api.saveMetadata(created.args.id, { title: p.title, description: p.description ?? '' })
          if (alive) toast.success(`Recovered your link "${p.title}"`)
        }
        return removePending(p.txHash)
      }
      try {
        await api.verify(p.txHash)
        toast.success('A payment was verified onchain')
        removePending(p.txHash)
      } catch (err) {
        if (err instanceof ApiError && (err.status === 422 || err.status === 404) && Date.now() - p.submittedAt > 10 * 60_000) {
          removePending(p.txHash)
        }
      }
    }

    const run = async () => {
      for (const p of listPending()) {
        if (Date.now() - p.submittedAt < FRESH_MS) continue
        try {
          await recover(p)
        } catch {
          // retry on the next pass
        }
      }
    }

    void run()
    const timer = setInterval(() => void run(), INTERVAL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [client])
}
