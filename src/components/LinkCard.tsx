import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Eye, QrCode as QrIcon, Share2, X } from 'lucide-react'
import { QrCode } from '@/components/QrCode'
import { CopyButton, StatusBadge, TokenGlyph } from '@/components/ui'
import { explorerTxUrl } from '@/config/network'
import type { TokenOption } from '@/hooks/usePayLink'
import { useShareLink } from '@/hooks/useShareLink'
import type { RequestView } from '@/lib/api'
import { formatDateTime, formatToken, timeUntil } from '@/lib/format'

export function LinkCardSkeleton() {
  return (
    <div className="card animate-pulse !p-5" aria-hidden>
      <div className="h-4 w-1/2 rounded bg-white/10" />
      <div className="mt-3 h-7 w-1/3 rounded bg-white/10" />
      <div className="mt-4 h-3 w-2/3 rounded bg-white/5" />
      <div className="mt-5 flex gap-2">
        <div className="h-10 w-24 rounded-2xl bg-white/5" />
        <div className="h-10 w-24 rounded-2xl bg-white/5" />
      </div>
    </div>
  )
}

export function LinkCard({ view, token }: { view: RequestView; token?: TokenOption }) {
  const r = view.request
  const [qrOpen, setQrOpen] = useState(false)
  const url = useShareLink(`/pay/${view.id}`)
  const target = r.amount > 0n ? r.amount : r.totalCap
  const pct = target > 0n ? Math.min(Number((r.totalPaid * 100n) / target), 100) : 0
  const amountText = r.amount > 0n ? formatToken(r.amount, r.tokenDecimals) : r.totalCap > 0n ? `up to ${formatToken(r.totalCap, r.tokenDecimals)}` : 'Any amount'

  return (
    <article className="card flex flex-col !p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 truncate text-lg font-semibold">{view.metadata?.title ?? 'Untitled link'}</h3>
        <StatusBadge status={view.status} partial={r.totalPaid > 0n && r.amount > 0n && !r.completed} />
      </div>
      {view.metadata?.description && <p className="mt-1 line-clamp-2 text-sm" style={{ color: 'var(--muted)' }}>{view.metadata.description}</p>}

      <p className="display mt-4 flex items-center gap-2 text-3xl font-bold tabular">
        {token && <TokenGlyph symbol={token.symbol} size={24} />}
        {amountText} <span className="text-base" style={{ color: 'var(--subtle)' }}>{token?.symbol}</span>
      </p>

      {target > 0n && (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--accent-grad)' }} />
          </div>
          <p className="mt-1 text-xs tabular" style={{ color: 'var(--muted)' }}>{formatToken(r.totalPaid, r.tokenDecimals)} of {formatToken(target, r.tokenDecimals)} paid</p>
        </div>
      )}

      <p className="mt-3 flex flex-wrap gap-x-3 gap-y-0.5 text-xs" style={{ color: 'var(--subtle)' }}>
        <span>Created {formatDateTime(r.createdAt)}</span>
        <span>{r.paymentCount} payment{r.paymentCount === 1 ? '' : 's'}</span>
        {r.expiresAt > 0n && <span>{view.status === 1 ? timeUntil(r.expiresAt) : `Expires ${formatDateTime(r.expiresAt)}`}</span>}
        {view.creation && <a href={explorerTxUrl(view.creation.txHash)} target="_blank" rel="noopener noreferrer" className="underline">Creation tx</a>}
      </p>

      <div className="mt-5 flex flex-wrap gap-2">
        <CopyButton text={url ?? ''} label="Copy link" disabled={!url} />
        {typeof navigator.share === 'function' && url && (
          <button type="button" className="btn-ghost !min-h-[40px] !px-3.5" onClick={() => void navigator.share({ title: view.metadata?.title ?? 'PayLink payment', url }).catch(() => undefined)}>
            <Share2 className="size-4" /> Share
          </button>
        )}
        <button type="button" className="btn-ghost !min-h-[40px] !px-3.5" disabled={!url} onClick={() => setQrOpen(true)}>
          <QrIcon className="size-4" /> QR
        </button>
        <Link to={`/app/links/${view.id}`} className="btn-ghost !min-h-[40px] !px-3.5">
          <Eye className="size-4" /> Details
        </Link>
      </div>

      <AnimatePresence>
        {qrOpen && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setQrOpen(false)}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
            <motion.div
              role="dialog"
              aria-label="QR code"
              className="relative w-full max-w-sm rounded-3xl p-6"
              style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}
              initial={{ scale: 0.95, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 12 }}
              onClick={(e) => e.stopPropagation()}
            >
              <button type="button" className="btn-ghost absolute right-3 top-3 !min-h-[36px] !px-2.5" onClick={() => setQrOpen(false)} aria-label="Close"><X className="size-4" /></button>
              <h3 className="mb-4 pr-10 text-lg font-semibold">{view.metadata?.title ?? 'Payment link'}</h3>
              <QrCode value={url} filename={`paylink-${view.id.slice(2, 10)}`} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  )
}
