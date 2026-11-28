import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { isHash } from 'viem'
import { useAccount, usePublicClient, useSignMessage, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { ArrowLeft, Ban, ExternalLink, PartyPopper, Share2 } from 'lucide-react'
import { PaymentList } from '@/components/PaymentList'
import { QrCode } from '@/components/QrCode'
import { AddressText, CopyButton, EmptyState, Notice, Spinner, StatusBadge, TokenGlyph } from '@/components/ui'
import { ACTIVE_NETWORK, explorerAddressUrl } from '@/config/network'
import { useRequestDetail } from '@/hooks/useMerchantData'
import { payLinkContract, useTokens } from '@/hooks/usePayLink'
import { useShareLink } from '@/hooks/useShareLink'
import { manageMessage } from '@/lib/auth'
import { ApiError, RequestStatus, api } from '@/lib/api'
import { requirePayLinkAddress } from '@/config/network'
import { isUserRejection, parseOnchainError } from '@/lib/errors'
import { formatDateTime, formatToken } from '@/lib/format'

export default function LinkDetail() {
  const { id = '' } = useParams()
  const location = useLocation()
  const justCreated = Boolean((location.state as { justCreated?: boolean } | null)?.justCreated)
  const { address } = useAccount()
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })
  const { writeContractAsync } = useWriteContract()
  const queryClient = useQueryClient()
  const { tokens, find } = useTokens()
  const [cancelling, setCancelling] = useState(false)
  const [signing, setSigning] = useState(false)
  const { signMessageAsync } = useSignMessage()
  const valid = isHash(id)
  const shareUrl = useShareLink(valid ? `/pay/${id}` : null)

  const { data: view, isLoading, error, refetch } = useRequestDetail(valid ? id : null)

  if (!valid) return <EmptyState icon={<Ban className="size-6" />} title="Invalid link ID" body="That does not look like a PayLink request ID." action={<Link to="/app/links" className="btn-primary">Back to links</Link>} />
  if (isLoading) return <div className="flex justify-center py-20"><Spinner className="size-6" /></div>
  if (error || !view) {
    return (
      <EmptyState
        icon={<Ban className="size-6" />}
        title="Could not load this link"
        body={`${error?.message ?? 'The request could not be read.'} It may not exist on ${ACTIVE_NETWORK.name}, or the blockchain connection failed.`}
        action={<div className="flex gap-2"><button type="button" className="btn-primary" onClick={() => void refetch()}>Retry</button><Link to="/app/links" className="btn-ghost">Back to links</Link></div>}
      />
    )
  }

  const r = view.request
  const token = find(r.token)
  const isOwner = address?.toLowerCase() === r.merchant.toLowerCase()
  const canCancel = isOwner && (view.status === RequestStatus.Active || view.status === RequestStatus.Expired)
  const target = r.amount > 0n ? r.amount : r.totalCap
  const fmt = (v: bigint) => formatToken(v, r.tokenDecimals)

  async function setPublic(visible: boolean) {
    setSigning(true)
    try {
      const issuedAt = Math.floor(Date.now() / 1000)
      const message = manageMessage({ action: visible ? 'publish' : 'unpublish', requestId: id, chainId: ACTIVE_NETWORK.chainId, contract: requirePayLinkAddress(), issuedAt })
      const signature = await signMessageAsync({ message })
      await api.setVisibility(id as `0x${string}`, visible, { issuedAt, signature })
      await queryClient.invalidateQueries({ queryKey: ['request'] })
      await queryClient.invalidateQueries({ queryKey: ['merchant-requests'] })
      toast.success(visible ? 'Title and description are public again' : 'Title and description hidden from other people')
    } catch (err) {
      if (!isUserRejection(err)) toast.error(err instanceof ApiError ? err.message : parseOnchainError(err))
    } finally {
      setSigning(false)
    }
  }

  async function cancel() {
    if (!client) return
    setCancelling(true)
    try {
      const hash = await writeContractAsync({ ...payLinkContract(), functionName: 'cancelRequest', args: [id as `0x${string}`] })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('reverted')
      toast.success('Link cancelled')
      await queryClient.invalidateQueries({ queryKey: ['request'] })
      await queryClient.invalidateQueries({ queryKey: ['merchant-requests'] })
    } catch (err) {
      if (!isUserRejection(err)) toast.error(parseOnchainError(err))
    } finally {
      setCancelling(false)
    }
  }

  const rows: [string, React.ReactNode][] = [
    ['Recipient', <a key="r" href={explorerAddressUrl(r.recipient)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1"><AddressText address={r.recipient} /><ExternalLink className="size-3" /></a>],
    ['Type', r.amount > 0n ? (r.allowPartial ? 'Fixed, installments allowed' : 'Fixed, one payment') : r.singlePayment ? 'Flexible, one payment' : 'Flexible'],
    ['Per payment', `${r.minPayment > 0n ? `min ${fmt(r.minPayment)}` : 'no minimum'} · ${r.maxPayment > 0n ? `max ${fmt(r.maxPayment)}` : 'no maximum'}`],
    ['Created', formatDateTime(r.createdAt)],
    ['Expires', r.expiresAt > 0n ? formatDateTime(r.expiresAt) : 'Never'],
  ]

  return (
    <div>
      <Link to="/app/links" className="mb-4 inline-flex items-center gap-1.5 text-sm" style={{ color: 'var(--muted)' }}><ArrowLeft className="size-4" /> My links</Link>
      {view.backendError && <div className="mb-4"><Notice tone="warn">The link title could not be loaded from the backend ({view.backendError}). Everything else is read from the blockchain.</Notice></div>}
      {justCreated && <div className="mb-4"><Notice tone="success"><span className="flex items-center gap-2"><PartyPopper className="size-4" /> Your link is live. Share it or print the QR code.</span></Notice></div>}

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="grid gap-5">
          <div className="card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-3xl font-bold">{view.metadata?.title ?? 'Untitled link'}</h1>
                {view.metadata?.description && <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>{view.metadata.description}</p>}
              </div>
              <StatusBadge status={view.status} partial={r.totalPaid > 0n && r.amount > 0n && !r.completed} />
            </div>
            <div className="card-inner mt-5">
              <p className="label">Received</p>
              <p className="display flex items-center gap-2 text-3xl font-bold tabular">
                {token && <TokenGlyph symbol={token.symbol} size={26} />}
                {fmt(r.totalPaid)} <span className="text-lg" style={{ color: 'var(--subtle)' }}>{token?.symbol}</span>
              </p>
              {target > 0n && <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>of {fmt(target)} · {fmt(view.remaining)} remaining</p>}
            </div>
            <dl className="mt-5 grid gap-3 text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <dt style={{ color: 'var(--subtle)' }}>{k}</dt>
                  <dd className="text-right">{v}</dd>
                </div>
              ))}
            </dl>
            {isOwner && view.metadata && (
              <div className="mt-6 rounded-2xl p-4" style={{ background: 'var(--surface)' }}>
                <p className="text-sm font-semibold">Public title and description</p>
                <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                  {view.metadataHidden ? 'Hidden: other people see a generic payment request.' : 'Visible to anyone who opens this link.'} Changing this asks you to sign a message (no gas, no payment).
                </p>
                <button type="button" className="btn-ghost mt-3 !min-h-[40px] !px-3.5" disabled={signing} onClick={() => void setPublic(Boolean(view.metadataHidden))}>
                  {signing ? <Spinner /> : null}
                  {view.metadataHidden ? 'Show title and description' : 'Hide title and description'}
                </button>
              </div>
            )}
            {canCancel && (
              <button type="button" className="btn-danger mt-6" disabled={cancelling} onClick={() => void cancel()}>
                {cancelling ? <Spinner /> : <Ban className="size-4" />} Cancel this link
              </button>
            )}
          </div>

          <div className="card">
            <h2 className="mb-4 text-xl font-semibold">Payments</h2>
            {view.payments.length > 0 ? (
              <PaymentList payments={view.payments} tokens={tokens} perspective="received" />
            ) : (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>No payments yet. They appear here once confirmed onchain.</p>
            )}
          </div>
        </div>

        <div className="card h-fit">
          <h2 className="mb-1 text-xl font-semibold">Share</h2>
          <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>Anyone with this link can open the payment page.</p>
          <div className="mb-4 flex justify-center"><QrCode value={shareUrl} filename={`paylink-${id.slice(2, 10)}`} /></div>
          <div className="card-inner mono mb-3 break-all text-xs" style={{ color: 'var(--ink-2)' }}>{shareUrl ?? 'Preparing link…'}</div>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={shareUrl ?? ''} label="Copy link" disabled={!shareUrl} />
            {typeof navigator.share === 'function' && shareUrl && (
              <button type="button" className="btn-ghost !min-h-[40px] !px-3.5" onClick={() => void navigator.share({ title: view.metadata?.title ?? 'PayLink payment', url: shareUrl }).catch(() => undefined)}>
                <Share2 className="size-4" /> Share
              </button>
            )}
            {shareUrl && <a className="btn-ghost !min-h-[40px] !px-3.5" href={shareUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" /> Open</a>}
          </div>
        </div>
      </div>
    </div>
  )
}
