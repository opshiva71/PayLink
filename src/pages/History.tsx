import { useMemo, useState } from 'react'
import { Download, ReceiptText } from 'lucide-react'
import { LinkRow } from '@/components/LinkRow'
import { PaymentList } from '@/components/PaymentList'
import { Segmented } from '@/components/form'
import { EmptyState, Notice, PageHeader, Spinner } from '@/components/ui'
import { useMerchantPayments, useMerchantRequests, usePayerPayments } from '@/hooks/useMerchantData'
import { useTokens } from '@/hooks/usePayLink'
import { paymentsToCsv } from '@/lib/analytics'

type Tab = 'received' | 'sent' | 'created'

export default function History() {
  const [tab, setTab] = useState<Tab>('received')
  const [tokenFilter, setTokenFilter] = useState('all')
  const { tokens } = useTokens()
  const received = useMerchantPayments()
  const sent = usePayerPayments()
  const requests = useMerchantRequests()
  const active = tab === 'received' ? received : tab === 'sent' ? sent : requests

  const titles = useMemo(() => Object.fromEntries((requests.data?.requests ?? []).map((r) => [r.id.toLowerCase(), r.metadata?.title ?? 'Payment link'])), [requests.data])
  const created = requests.data?.requests ?? []
  const list = (tab === 'created' ? [] : (tab === 'received' ? received : sent).data?.payments ?? []).filter((p) => tokenFilter === 'all' || p.token.toLowerCase() === tokenFilter)

  function exportCsv() {
    const csv = paymentsToCsv(list, (t) => tokens.find((x) => x.address.toLowerCase() === t.toLowerCase()), (id) => titles[id.toLowerCase()] ?? 'Payment link')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `paylink-${tab}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <PageHeader title="Transaction history" subtitle="Payments listed here were verified against the blockchain. Links you created are under Links created." action={<button type="button" className="btn-ghost" disabled={!list.length || tab === 'created'} onClick={exportCsv}><Download className="size-4" /> Export CSV</button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-96"><Segmented label="Direction" value={tab} onChange={setTab} options={[{ value: 'received', label: 'Received' }, { value: 'sent', label: 'Sent' }, { value: 'created', label: 'Links created' }]} /></div>
        <select className="input !w-auto" value={tokenFilter} onChange={(e) => setTokenFilter(e.target.value)} aria-label="Filter by asset">
          <option value="all">All assets</option>
          {tokens.map((t) => <option key={t.address} value={t.address.toLowerCase()}>{t.symbol}</option>)}
        </select>
      </div>
      {active.error && <div className="mb-4"><Notice tone="danger">Could not read transactions from the blockchain. Check your connection and reload to retry.</Notice></div>}
      {active.isLoading ? (
        <div className="flex justify-center py-16"><Spinner className="size-6" /></div>
      ) : tab === 'created' ? (
        created.length === 0 ? (
          <EmptyState icon={<ReceiptText className="size-6" />} title="No links created yet" body="Links you create appear here, whether or not anyone has paid them." />
        ) : (
          <div className="grid gap-2.5">{created.map((v) => <LinkRow key={v.id} view={v} token={tokens.find((t) => t.address.toLowerCase() === v.request.token.toLowerCase())} />)}</div>
        )
      ) : list.length === 0 ? (
        <EmptyState icon={<ReceiptText className="size-6" />} title={tab === 'received' ? 'No payments received yet' : 'No payments sent yet'} body="Verified payments appear here as soon as they are confirmed onchain." />
      ) : (
        <div className="card"><PaymentList payments={list} tokens={tokens} titles={titles} perspective={tab} /></div>
      )}
    </div>
  )
}
