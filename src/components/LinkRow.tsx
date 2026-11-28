import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { TokenOption } from '@/hooks/usePayLink'
import type { RequestView } from '@/lib/api'
import { formatToken, timeUntil } from '@/lib/format'
import { StatusBadge, TokenGlyph } from '@/components/ui'

export function describeAmount(v: RequestView, token?: TokenOption): string {
  const d = v.request.tokenDecimals
  if (v.request.amount > 0n) return formatToken(v.request.amount, d)
  return v.request.totalCap > 0n ? `up to ${formatToken(v.request.totalCap, d)}` : token ? 'Any amount' : 'Any amount'
}

export function LinkRow({ view, token }: { view: RequestView; token?: TokenOption }) {
  const r = view.request
  const d = r.tokenDecimals
  const target = r.amount > 0n ? r.amount : r.totalCap
  const pct = target > 0n ? Number((r.totalPaid * 100n) / target) : 0
  return (
    <Link to={`/app/links/${view.id}`} className="card-inner flex items-center justify-between gap-3 transition-colors hover:bg-white/5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold">{view.metadata?.title ?? 'Untitled link'}</p>
          <StatusBadge status={view.status} partial={r.totalPaid > 0n && r.amount > 0n && !r.completed} />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs" style={{ color: 'var(--subtle)' }}>
          <span className="flex items-center gap-1 tabular">
            {token && <TokenGlyph symbol={token.symbol} size={14} />}
            {describeAmount(view, token)} {token?.symbol}
          </span>
          <span>{r.paymentCount} payment{r.paymentCount === 1 ? '' : 's'}</span>
          {r.totalPaid > 0n && <span className="tabular">{formatToken(r.totalPaid, d)} received</span>}
          {r.expiresAt > 0n && view.status === 1 && <span>{timeUntil(r.expiresAt)}</span>}
        </p>
        {target > 0n && r.totalPaid > 0n && (
          <div className="mt-2 h-1 w-40 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%`, background: 'var(--accent-grad)' }} />
          </div>
        )}
      </div>
      <ChevronRight className="size-4 shrink-0" style={{ color: 'var(--subtle)' }} />
    </Link>
  )
}
