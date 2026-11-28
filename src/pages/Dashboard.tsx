import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CircleCheck, Link2, Plus, Users, Wallet } from 'lucide-react'
import { useAccount } from 'wagmi'
import { LinkRow } from '@/components/LinkRow'
import { PaymentList } from '@/components/PaymentList'
import { EmptyState, Notice, PageHeader, Spinner, StatTile, TokenGlyph } from '@/components/ui'
import { Segmented } from '@/components/form'
import { useMerchantPayments, useMerchantRequests, usePayerPayments } from '@/hooks/useMerchantData'
import { useTokens } from '@/hooks/usePayLink'
import { RequestStatus } from '@/lib/api'
import { statusCounts, totalsByToken } from '@/lib/analytics'
import { formatToken, shortAddress } from '@/lib/format'
import { listPending } from '@/lib/pending'

export default function Dashboard() {
  const { address } = useAccount()
  const { tokens, find } = useTokens()
  const requests = useMerchantRequests()
  const payments = useMerchantPayments()
  const sentQuery = usePayerPayments()
  const [tab, setTab] = useState<'received' | 'sent'>('received')
  const [pending, setPending] = useState(() => listPending().length)

  useEffect(() => {
    const update = () => setPending(listPending().length)
    window.addEventListener('paylink:pending', update)
    return () => window.removeEventListener('paylink:pending', update)
  }, [])

  const reqs = requests.data?.requests ?? []
  const pays = payments.data?.payments ?? []
  const counts = statusCounts(reqs)
  const sent = sentQuery.data?.payments ?? []
  const totals = totalsByToken(pays)
  const sentTotals = totalsByToken(sent)
  const titles = Object.fromEntries(reqs.map((r) => [r.id.toLowerCase(), r.metadata?.title ?? 'Payment link']))
  const loading = requests.isLoading || payments.isLoading || sentQuery.isLoading
  const backendDown = Boolean(requests.error || payments.error || sentQuery.error)
  const active = reqs.filter((r) => r.status === RequestStatus.Active).slice(0, 4)

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={address ? `Connected as ${shortAddress(address)}` : undefined}
        action={<Link to="/app/create" className="btn-primary"><Plus className="size-4" /> Create link</Link>}
      />
      {backendDown && <div className="mb-4"><Notice tone="danger">Could not read your links and payments from the blockchain. Your funds and links are unaffected: this is a connection problem. Reload to retry.</Notice></div>}
      {pending > 0 && <div className="mb-4"><Notice tone="info">{pending} transaction{pending > 1 ? 's are' : ' is'} being tracked. They will be confirmed automatically.</Notice></div>}

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        {([
          { key: 'received', label: 'Total received (verified)', map: totals, bg: 'linear-gradient(135deg, rgba(79,140,255,0.12), rgba(139,92,246,0.12))' },
          { key: 'sent', label: 'Total sent (verified)', map: sentTotals, bg: undefined },
        ] as const).map((group) => (
          <section key={group.key} className="card" style={group.bg ? { background: group.bg } : undefined}>
            <p className="label flex items-center gap-1.5"><Wallet className="size-3.5" /> {group.label}</p>
            {loading ? <Spinner className="size-5" /> : (
              <div className="flex flex-wrap gap-x-10 gap-y-3">
                {tokens.map((t) => (
                  <p key={t.address} className="display flex items-center gap-2 text-3xl font-bold tabular sm:text-4xl">
                    <TokenGlyph symbol={t.symbol} size={28} />
                    {formatToken(group.map.get(t.address.toLowerCase()) ?? 0n, t.decimals)}
                    <span className="text-base" style={{ color: 'var(--subtle)' }}>{t.symbol}</span>
                  </p>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>Each asset is counted separately. Only payments confirmed onchain are included.</p>
          </section>
        ))}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Active links" value={counts[RequestStatus.Active] ?? 0} icon={<Link2 className="size-3.5" />} />
        <StatTile label="Fully paid" value={counts[RequestStatus.Completed] ?? 0} icon={<CircleCheck className="size-3.5" />} />
        <StatTile label="Received" value={pays.length} />
        <StatTile label="Sent" value={sent.length} icon={<Users className="size-3.5" />} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Recent payments</h2>
            <Link to="/app/history" className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: '#a9c3ff' }}>All <ArrowRight className="size-3" /></Link>
          </div>
          <div className="mb-4"><Segmented label="Direction" value={tab} onChange={setTab} options={[{ value: 'received', label: 'Received' }, { value: 'sent', label: 'Sent' }]} /></div>
          {(tab === 'received' ? pays : sent).length
            ? <PaymentList payments={(tab === 'received' ? pays : sent).slice(0, 5)} tokens={tokens} titles={titles} perspective={tab} />
            : <p className="text-sm" style={{ color: 'var(--muted)' }}>{tab === 'received' ? 'No payments received yet. Share a link to get started.' : 'You have not paid any links with this wallet yet.'}</p>}
        </section>
        <section className="card">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-semibold">Active links</h2>
            <Link to="/app/links" className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: '#a9c3ff' }}>All <ArrowRight className="size-3" /></Link>
          </div>
          {active.length ? <div className="grid gap-2.5">{active.map((v) => <LinkRow key={v.id} view={v} token={find(v.request.token)} />)}</div> : (
            <EmptyState icon={<Link2 className="size-5" />} title="No active links" body="Create a payment link and share it with a customer." action={<Link to="/app/create" className="btn-primary">Create a link</Link>} />
          )}
        </section>
      </div>
    </div>
  )
}
