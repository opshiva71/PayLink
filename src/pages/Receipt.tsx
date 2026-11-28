import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { isHash } from 'viem'
import { BadgeCheck, ExternalLink, Printer, SearchX, TriangleAlert } from 'lucide-react'
import { AddressText, CopyButton, EmptyState, Spinner, TokenGlyph } from '@/components/ui'
import { explorerAddressUrl, explorerTxUrl } from '@/config/network'
import { useTokens } from '@/hooks/usePayLink'
import { useShareLink } from '@/hooks/useShareLink'
import { ApiError, api, type PaymentRecord } from '@/lib/api'
import { formatDateTime, formatToken } from '@/lib/format'

async function loadReceipt(hash: `0x${string}`): Promise<PaymentRecord[]> {
  const stored = await api.paymentsByTx(hash)
  if (stored.payments.length > 0) return stored.payments
  // Not stored yet: ask the backend to check the transaction against the chain. Throws unless verified.
  return (await api.verify(hash)).payments
}

export default function Receipt() {
  const { txHash = '' } = useParams()
  const valid = isHash(txHash)
  const { find } = useTokens()
  const shareUrl = useShareLink(valid ? `/receipt/${txHash}` : null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['receipt', txHash],
    queryFn: () => loadReceipt(txHash as `0x${string}`),
    enabled: valid,
    retry: (count, err) => err instanceof ApiError && err.status === 202 && count < 3,
    retryDelay: 2000,
  })
  const first = data?.[0]
  const meta = useQuery({
    queryKey: ['request-meta', first?.requestId],
    queryFn: () => api.request(first!.requestId),
    enabled: Boolean(first),
  })

  if (!valid) return <Wrap><EmptyState icon={<SearchX className="size-6" />} title="Invalid transaction hash" body="That does not look like a transaction hash." action={<Link to="/" className="btn-primary">Go home</Link>} /></Wrap>
  if (isLoading) return <Wrap><div className="flex flex-col items-center gap-3 py-20"><Spinner className="size-6" /><p className="text-sm" style={{ color: 'var(--muted)' }}>Checking this transaction onchain…</p></div></Wrap>
  if (error || !first) {
    const reason = error instanceof ApiError ? error.message : 'Verification failed.'
    return (
      <Wrap>
        <div className="card text-center">
          <TriangleAlert className="mx-auto mb-3 size-8" style={{ color: 'var(--warn)' }} />
          <h1 className="text-2xl font-bold">Payment not verified</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm" style={{ color: 'var(--muted)' }}>{reason} A payment is only shown as successful after its receipt and contract event are confirmed.</p>
          <a href={explorerTxUrl(txHash)} target="_blank" rel="noopener noreferrer" className="btn-ghost mt-5">View on explorer <ExternalLink className="size-4" /></a>
        </div>
      </Wrap>
    )
  }

  return (
    <Wrap>
      {data.map((p) => {
        const token = find(p.token)
        return (
          <div key={p.key} className="card mb-4 print:border-0">
            <div className="flex flex-col items-center text-center">
              <span className="mb-3 flex size-14 items-center justify-center rounded-full" style={{ background: 'rgba(111,224,160,0.14)', color: 'var(--success)' }}>
                <BadgeCheck className="size-8" />
              </span>
              <p className="text-sm font-semibold" style={{ color: 'var(--success)' }}>Payment verified onchain</p>
              <p className="display mt-2 flex items-center gap-2 text-5xl font-bold tabular">
                {token && <TokenGlyph symbol={token.symbol} size={36} />}
                {token ? formatToken(BigInt(p.amount), token.decimals) : p.amount}
                <span className="text-xl" style={{ color: 'var(--subtle)' }}>{token?.symbol}</span>
              </p>
              {meta.data?.metadata && <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>{meta.data.metadata.title}</p>}
            </div>

            <dl className="mt-6 grid gap-3 text-sm">
              {[
                { k: 'From', v: <a href={explorerAddressUrl(p.payer)} target="_blank" rel="noopener noreferrer"><AddressText address={p.payer} full /></a> },
                { k: 'To', v: <a href={explorerAddressUrl(p.recipient)} target="_blank" rel="noopener noreferrer"><AddressText address={p.recipient} full /></a> },
                { k: 'Time', v: formatDateTime(p.timestamp) },
                { k: 'Receipt ID', v: `#${p.receiptId}` },
                { k: 'Block', v: p.blockNumber },
                { k: 'Request', v: p.requestCompleted ? 'Now fully paid' : 'Still open' },
              ].map(({ k, v }) => (
                <div key={k} className="flex items-start justify-between gap-4">
                  <dt className="shrink-0" style={{ color: 'var(--subtle)' }}>{k}</dt>
                  <dd className="min-w-0 break-all text-right">{v}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-6 flex flex-wrap justify-center gap-2 print:hidden">
              <a href={explorerTxUrl(p.txHash)} target="_blank" rel="noopener noreferrer" className="btn-ghost !min-h-[40px] !px-3.5">Explorer <ExternalLink className="size-4" /></a>
              <CopyButton text={shareUrl ?? ''} label="Copy receipt link" disabled={!shareUrl} />
              <button type="button" className="btn-ghost !min-h-[40px] !px-3.5" onClick={() => window.print()}><Printer className="size-4" /> Print</button>
            </div>
          </div>
        )
      })}
      <p className="px-2 text-center text-xs" style={{ color: 'var(--subtle)' }}>
        Verified from the transaction receipt and the PayLink contract event, and cross-checked against the contract's stored receipt record.
      </p>
    </Wrap>
  )
}

const Wrap = ({ children }: { children: React.ReactNode }) => <div className="mx-auto w-full max-w-lg px-4 py-10">{children}</div>
