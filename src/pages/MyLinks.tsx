import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Link2, Plus, RefreshCw, Search } from 'lucide-react'
import { LinkCard, LinkCardSkeleton } from '@/components/LinkCard'
import { EmptyState, Notice, PageHeader, Spinner } from '@/components/ui'
import { ACTIVE_NETWORK } from '@/config/network'
import { useMerchantRequests } from '@/hooks/useMerchantData'
import { useTokens } from '@/hooks/usePayLink'
import { RequestStatus } from '@/lib/api'

const PAGE_SIZE = 9

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: String(RequestStatus.Active), label: 'Active' },
  { key: String(RequestStatus.Completed), label: 'Paid' },
  { key: String(RequestStatus.Expired), label: 'Expired' },
  { key: String(RequestStatus.Cancelled), label: 'Cancelled' },
]

export default function MyLinks() {
  const { data, isLoading, isFetching, error, refetch } = useMerchantRequests()
  const { find } = useTokens()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)

  const rows = useMemo(
    () =>
      (data?.requests ?? []).filter((v) => {
        if (filter !== 'all' && String(v.status) !== filter) return false
        const q = query.trim().toLowerCase()
        return !q || (v.metadata?.title ?? '').toLowerCase().includes(q) || v.id.toLowerCase().includes(q)
      }),
    [data, filter, query],
  )
  const visible = rows.slice(0, shown)
  const total = data?.requests.length ?? 0

  return (
    <div>
      <PageHeader
        title="My payment links"
        subtitle="Every request your wallet created, read directly from the PayLink contract."
        action={
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={() => void refetch()} disabled={isFetching} aria-label="Refresh links">
              {isFetching ? <Spinner /> : <RefreshCw className="size-4" />} Refresh
            </button>
            <Link to="/app/create" className="btn-primary"><Plus className="size-4" /> New link</Link>
          </div>
        }
      />

      {!ACTIVE_NETWORK.payLinkAddress && <Notice tone="warn">PayLink is not deployed on {ACTIVE_NETWORK.name}, so there are no links to load.</Notice>}

      {error ? (
        <div className="card flex flex-col items-center gap-3 py-10 text-center" role="alert">
          <AlertTriangle className="size-7" style={{ color: 'var(--danger)' }} />
          <h2 className="text-lg font-semibold">Could not read your links from the blockchain</h2>
          <p className="max-w-md text-sm" style={{ color: 'var(--muted)' }}>
            {error.message || 'The network request failed.'} Your links are safe onchain: this is a connection problem. Check your connection and try again.
          </p>
          <button type="button" className="btn-primary" onClick={() => void refetch()}><RefreshCw className="size-4" /> Retry</button>
        </div>
      ) : (
        <>
          {total > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2" style={{ color: 'var(--subtle)' }} />
                <input className="input !pl-11" placeholder="Search by title or ID" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE_SIZE) }} />
              </div>
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter links">
                {FILTERS.map((f) => (
                  <button key={f.key} role="tab" aria-selected={filter === f.key} onClick={() => { setFilter(f.key); setShown(PAGE_SIZE) }} className="btn-ghost !min-h-[40px] !px-3.5" style={filter === f.key ? { background: 'var(--surface-strong)', color: '#fff', borderColor: 'var(--border-strong)' } : undefined}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {data?.backendError && (
            <div className="mb-4"><Notice tone="warn">Titles and descriptions could not be loaded from the backend ({data.backendError}). Your links are loaded from the blockchain; the ones created in this browser keep their titles.</Notice></div>
          )}
          {data?.partialHistory && (
            <div className="mb-4"><Notice tone="warn">The deployment block is not configured, so only recent history was searched. Older links may be missing.</Notice></div>
          )}

          {isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <LinkCardSkeleton key={i} />)}</div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<Link2 className="size-6" />}
              title={total ? 'No links match' : 'No payment links yet'}
              body={total ? 'Try a different filter or search.' : 'Create your first link to start receiving payments. Links you create appear here immediately after the transaction confirms.'}
              action={total ? undefined : <Link to="/app/create" className="btn-primary">Create a link</Link>}
            />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visible.map((v) => <LinkCard key={v.id} view={v} token={find(v.request.token)} />)}
              </div>
              <div className="mt-5 flex items-center justify-between text-xs" style={{ color: 'var(--subtle)' }}>
                <span>Showing {visible.length} of {rows.length}</span>
                {rows.length > visible.length && <button type="button" className="btn-ghost" onClick={() => setShown((n) => n + PAGE_SIZE)}>Show more</button>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
