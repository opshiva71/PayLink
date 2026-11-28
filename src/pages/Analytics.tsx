import { useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { EmptyState, PageHeader, Spinner, StatTile, TokenGlyph } from '@/components/ui'
import { useMerchantPayments, useMerchantRequests } from '@/hooks/useMerchantData'
import { useTokens } from '@/hooks/usePayLink'
import { RequestStatus } from '@/lib/api'
import { dailyVolume, statusCounts, uniquePayers } from '@/lib/analytics'
import { formatToken } from '@/lib/format'

const STATUS_ROWS = [
  [RequestStatus.Active, 'Active', '#8fb4ff'],
  [RequestStatus.Completed, 'Fully paid', 'var(--success)'],
  [RequestStatus.Expired, 'Expired', 'var(--warn)'],
  [RequestStatus.Cancelled, 'Cancelled', 'var(--subtle)'],
] as const

export default function Analytics() {
  const { tokens } = useTokens()
  const payments = useMerchantPayments()
  const requests = useMerchantRequests()
  const [tokenAddr, setTokenAddr] = useState('')
  const token = tokens.find((t) => t.address.toLowerCase() === tokenAddr) ?? tokens[0]

  const all = payments.data?.payments ?? []
  const reqs = requests.data?.requests ?? []
  const mine = token ? all.filter((p) => p.token.toLowerCase() === token.address.toLowerCase()) : []
  const days = token ? dailyVolume(all, token.address, 14) : []

  if (payments.isLoading || requests.isLoading || !token) return <div className="flex justify-center py-20"><Spinner className="size-6" /></div>

  const volume = mine.reduce((sum, p) => sum + BigInt(p.amount), 0n)
  const largest = mine.reduce((m, p) => (BigInt(p.amount) > m ? BigInt(p.amount) : m), 0n)
  const average = mine.length ? volume / BigInt(mine.length) : 0n
  const maxDay = days.reduce((m, d) => (d.value > m ? d.value : m), 0n)
  const counts = statusCounts(reqs)
  const top = reqs
    .filter((r) => r.request.token.toLowerCase() === token.address.toLowerCase() && r.request.totalPaid > 0n)
    .sort((a, b) => (b.request.totalPaid > a.request.totalPaid ? 1 : -1))
    .slice(0, 5)

  return (
    <div>
      <PageHeader
        title="Payment analytics"
        subtitle="Computed from payments verified onchain. Assets are never added together."
        action={
          <div className="flex gap-1.5" role="tablist" aria-label="Asset">
            {tokens.map((t) => (
              <button key={t.address} role="tab" aria-selected={t.address === token.address} onClick={() => setTokenAddr(t.address.toLowerCase())} className="btn-ghost !min-h-[40px] !px-3.5" style={t.address === token.address ? { background: 'var(--surface-strong)', color: '#fff', borderColor: 'var(--border-strong)' } : undefined}>
                <TokenGlyph symbol={t.symbol} size={16} /> {t.symbol}
              </button>
            ))}
          </div>
        }
      />

      {all.length === 0 ? (
        <EmptyState icon={<BarChart3 className="size-6" />} title="No data yet" body="Analytics appear after your first verified payment." />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Volume" value={formatToken(volume, token.decimals)} sub={token.symbol} />
            <StatTile label="Payments" value={mine.length} />
            <StatTile label="Average" value={formatToken(average, token.decimals)} sub={token.symbol} />
            <StatTile label="Unique payers" value={uniquePayers(mine)} sub={`Largest ${formatToken(largest, token.decimals)} ${token.symbol}`} />
          </div>

          <section className="card mb-5">
            <h2 className="mb-1 text-xl font-semibold">Last 14 days</h2>
            <p className="mb-5 text-xs" style={{ color: 'var(--muted)' }}>Received {token.symbol} per day (UTC)</p>
            <div className="flex h-44 items-end gap-1.5" role="img" aria-label="Daily received volume">
              {days.map((d) => (
                <div key={d.start} className="group flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${formatToken(d.value, token.decimals)} ${token.symbol} (${d.count})`}>
                  <div className="w-full rounded-t-md transition-all group-hover:brightness-125" style={{ height: maxDay > 0n ? `${Math.max(Number((d.value * 100n) / maxDay), d.value > 0n ? 3 : 0)}%` : '0%', background: 'var(--accent-grad)' }} />
                  <div className="mt-1 h-px w-full" style={{ background: 'var(--border)' }} />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[10px]" style={{ color: 'var(--subtle)' }}>
              <span>{days[0]?.label}</span>
              <span>{days[days.length - 1]?.label}</span>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card">
              <h2 className="mb-4 text-xl font-semibold">Link status</h2>
              <ul className="grid gap-3">
                {STATUS_ROWS.map(([key, label, color]) => (
                  <li key={key} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: color }} />{label}</span>
                    <span className="tabular font-semibold">{counts[key] ?? 0}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="card">
              <h2 className="mb-4 text-xl font-semibold">Top links</h2>
              {top.length === 0 ? <p className="text-sm" style={{ color: 'var(--muted)' }}>No links have received {token.symbol} yet.</p> : (
                <ol className="grid gap-3">
                  {top.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="truncate">{r.metadata?.title ?? 'Untitled link'}</span>
                      <span className="tabular shrink-0 font-semibold">{formatToken(r.request.totalPaid, token.decimals)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
