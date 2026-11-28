import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { isHash } from 'viem'
import { useReadContract } from 'wagmi'
import { CalendarClock, CircleSlash, ExternalLink, SearchX } from 'lucide-react'
import { PayPanel } from '@/components/PayPanel'
import { AddressText, EmptyState, Notice, Spinner, StatusBadge, TokenGlyph } from '@/components/ui'
import { ACTIVE_NETWORK, explorerAddressUrl } from '@/config/network'
import { payLinkContract, useTokens } from '@/hooks/usePayLink'
import { RequestStatus, api, type RequestStatusValue } from '@/lib/api'
import { formatDateTime, formatToken, timeUntil } from '@/lib/format'
import { metadataHash } from '@/lib/metadata'
import { cachedMetadataFor } from '@/lib/metadataCache'

export default function PayPage() {
  const { id = '' } = useParams()
  const valid = isHash(id)
  const { find, isLoading: tokensLoading } = useTokens()
  const enabled = valid && Boolean(ACTIVE_NETWORK.payLinkAddress)

  const request = useReadContract({ ...payLinkContract(), functionName: 'getRequest', args: [id as `0x${string}`], query: { enabled, refetchInterval: 8000 } })
  const status = useReadContract({ ...payLinkContract(), functionName: 'requestStatus', args: [id as `0x${string}`], query: { enabled, refetchInterval: 8000 } })
  const remainingQ = useReadContract({ ...payLinkContract(), functionName: 'remainingAmount', args: [id as `0x${string}`], query: { enabled, refetchInterval: 8000 } })
  const info = useQuery({ queryKey: ['request-meta', id], queryFn: () => api.request(id as `0x${string}`), enabled, retry: 1, refetchInterval: 15000 })

  const r = request.data

  // Off-chain text is only shown when it hashes to the value recorded onchain.
  const metadata = useMemo(() => {
    const m = info.data?.metadata
    if (m && r && metadataHash(m).toLowerCase() === r.metadataHash.toLowerCase()) return m
    return r ? cachedMetadataFor(id, r.metadataHash) : null
  }, [info.data, r, id])

  if (!valid || !ACTIVE_NETWORK.payLinkAddress) {
    return <Shell><EmptyState icon={<SearchX className="size-6" />} title="Invalid payment link" body="This link is malformed or PayLink is not available on this network." action={<Link to="/" className="btn-primary">Go home</Link>} /></Shell>
  }
  if (request.isLoading || status.isLoading) return <Shell><div className="flex justify-center py-20"><Spinner className="size-6" /></div></Shell>
  if (request.error || !r) {
    return <Shell><EmptyState icon={<SearchX className="size-6" />} title="Payment request not found" body={`No request with this ID exists on ${ACTIVE_NETWORK.name}. Ask the sender to share the link again.`} action={<Link to="/" className="btn-primary">Go home</Link>} /></Shell>
  }

  const st = (status.data ?? RequestStatus.None) as RequestStatusValue
  const token = find(r.token)
  const decimals = r.tokenDecimals
  const target = r.amount > 0n ? r.amount : r.totalCap
  const pct = target > 0n ? Math.min(Number((r.totalPaid * 100n) / target), 100) : 0
  const payable = st === RequestStatus.Active

  return (
    <Shell>
      <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <div className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="label">Payment request</p>
              <h1 className="text-3xl font-bold sm:text-4xl">{metadata?.title ?? 'Payment request'}</h1>
              {metadata?.description && <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>{metadata.description}</p>}
            </div>
            <StatusBadge status={st} partial={r.totalPaid > 0n && r.amount > 0n && !r.completed} />
          </div>

          <div className="card-inner mt-5">
            <p className="label">{r.amount > 0n ? 'Total amount' : 'Amount'}</p>
            <p className="display flex items-center gap-2 text-4xl font-bold tabular">
              {token && <TokenGlyph symbol={token.symbol} size={30} />}
              {r.amount > 0n ? formatToken(r.amount, decimals) : 'You choose'}
              {r.amount > 0n && <span className="text-xl" style={{ color: 'var(--subtle)' }}>{token?.symbol}</span>}
            </p>
            {target > 0n && (
              <div className="mt-3">
                <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }}>
                  <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: 'var(--accent-grad)' }} />
                </div>
                <p className="mt-1.5 text-xs tabular" style={{ color: 'var(--muted)' }}>{formatToken(r.totalPaid, decimals)} paid · {formatToken(remainingQ.data ?? 0n, decimals)} remaining</p>
              </div>
            )}
          </div>

          <dl className="mt-5 grid gap-3 text-sm">
            <Row k="Pay to"><a href={explorerAddressUrl(r.recipient)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1"><AddressText address={r.recipient} full /><ExternalLink className="size-3 shrink-0" /></a></Row>
            <Row k="Asset">{token ? `${token.symbol} on ${ACTIVE_NETWORK.name}` : 'Unknown asset'}</Row>
            <Row k="Payments">{r.amount > 0n ? (r.allowPartial ? 'Installments allowed' : 'One payment, full amount') : r.singlePayment ? 'One payment' : 'Any number of payments'}</Row>
            {r.expiresAt > 0n && <Row k="Expires"><span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3.5" /> {formatDateTime(r.expiresAt)} ({timeUntil(r.expiresAt)})</span></Row>}
          </dl>
        </div>

        {payable && !tokensLoading ? (
          <PayPanel id={id} request={r} remaining={remainingQ.data ?? 0n} token={token} />
        ) : payable ? (
          <div className="flex justify-center py-10"><Spinner className="size-6" /></div>
        ) : (
          <div className="card h-fit">
            <CircleSlash className="mb-3 size-6" style={{ color: 'var(--subtle)' }} />
            <h2 className="text-xl font-semibold">
              {st === RequestStatus.Completed ? 'This request is fully paid' : st === RequestStatus.Expired ? 'This request has expired' : st === RequestStatus.Cancelled ? 'This request was cancelled' : 'Not payable'}
            </h2>
            <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>No further payments can be made to this link.</p>
            {info.data?.payments && info.data.payments.length > 0 && st === RequestStatus.Completed && (
              <Link to={`/receipt/${info.data.payments[0].txHash}`} className="btn-ghost mt-4">View latest receipt</Link>
            )}
          </div>
        )}
      </div>
      {info.error && <div className="mt-4"><Notice tone="warn">Payment history is unavailable right now. You can still pay: the amount, recipient and asset above are read directly from the blockchain.</Notice></div>}
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-12">{children}</div>
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0" style={{ color: 'var(--subtle)' }}>{k}</dt>
      <dd className="min-w-0 break-all text-right">{children}</dd>
    </div>
  )
}
