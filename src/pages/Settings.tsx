import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { erc20Abi, type Address } from 'viem'
import { useAccount, usePublicClient, useReadContract, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { ExternalLink, ServerCog, ShieldOff, Trash2 } from 'lucide-react'
import { Field } from '@/components/form'
import { Notice, PageHeader, Spinner } from '@/components/ui'
import { ACTIVE_NETWORK, explorerAddressUrl, explorerTxUrl, requirePayLinkAddress } from '@/config/network'
import { useTokens, type TokenOption } from '@/hooks/usePayLink'
import { api } from '@/lib/api'
import { isUserRejection, parseOnchainError } from '@/lib/errors'
import { formatToken, shortHash } from '@/lib/format'
import { clearPending, listPending } from '@/lib/pending'
import { loadPrefs, savePrefs, type ExpiryPreset } from '@/lib/prefs'

function Approval({ token }: { token: TokenOption }) {
  const { address } = useAccount()
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })
  const { writeContractAsync } = useWriteContract()
  const [busy, setBusy] = useState(false)
  const { data, refetch } = useReadContract({ address: token.address, abi: erc20Abi, functionName: 'allowance', args: [address as Address, requirePayLinkAddress()], chainId: ACTIVE_NETWORK.chainId, query: { enabled: Boolean(address) } })

  async function revoke() {
    if (!client) return
    setBusy(true)
    try {
      const hash = await writeContractAsync({ address: token.address, abi: erc20Abi, functionName: 'approve', args: [requirePayLinkAddress(), 0n], chainId: ACTIVE_NETWORK.chainId })
      await client.waitForTransactionReceipt({ hash })
      await refetch()
      toast.success(`${token.symbol} approval revoked`)
    } catch (err) {
      if (!isUserRejection(err)) toast.error(parseOnchainError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex items-center justify-between gap-3 text-sm">
      <span>{token.symbol} allowance to PayLink: <span className="tabular font-semibold">{data === undefined ? '…' : formatToken(data, token.decimals)}</span></span>
      <button type="button" className="btn-ghost !min-h-[38px] !px-3.5" disabled={busy || !data} onClick={() => void revoke()}>
        {busy ? <Spinner /> : <ShieldOff className="size-4" />} Revoke
      </button>
    </li>
  )
}

export default function SettingsPage() {
  const { tokens } = useTokens()
  const [prefs, setPrefs] = useState(loadPrefs)
  const [pending, setPending] = useState(listPending)
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 10000, retry: 0 })

  useEffect(() => savePrefs(prefs), [prefs])
  useEffect(() => {
    const update = () => setPending(listPending())
    window.addEventListener('paylink:pending', update)
    return () => window.removeEventListener('paylink:pending', update)
  }, [])

  const idx = health.data?.indexer

  return (
    <div>
      <PageHeader title="Settings" subtitle="Preferences are stored in this browser only." />
      <div className="grid gap-5">
        <section className="card grid gap-4">
          <h2 className="text-xl font-semibold">Defaults for new links</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Default asset">
              <select className="input" value={prefs.defaultToken} onChange={(e) => setPrefs({ ...prefs, defaultToken: e.target.value })}>
                <option value="">First available</option>
                {tokens.filter((t) => t.enabled).map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}
              </select>
            </Field>
            <Field label="Default expiry">
              <select className="input" value={prefs.defaultExpiry} onChange={(e) => setPrefs({ ...prefs, defaultExpiry: e.target.value as ExpiryPreset })}>
                <option value="never">Never</option>
                <option value="1h">1 hour</option>
                <option value="24h">24 hours</option>
                <option value="7d">7 days</option>
                <option value="30d">30 days</option>
              </select>
            </Field>
          </div>
        </section>

        <section className="card">
          <h2 className="mb-4 text-xl font-semibold">Network and contract</h2>
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between gap-4"><dt style={{ color: 'var(--subtle)' }}>Network</dt><dd>{ACTIVE_NETWORK.name} (chain {ACTIVE_NETWORK.chainId})</dd></div>
            <div className="flex justify-between gap-4"><dt style={{ color: 'var(--subtle)' }}>PayLink contract</dt><dd className="min-w-0 break-all text-right">{ACTIVE_NETWORK.payLinkAddress ? <a href={explorerAddressUrl(ACTIVE_NETWORK.payLinkAddress)} target="_blank" rel="noopener noreferrer" className="mono inline-flex items-center gap-1 text-xs">{ACTIVE_NETWORK.payLinkAddress}<ExternalLink className="size-3 shrink-0" /></a> : 'Not deployed'}</dd></div>
            <div className="flex justify-between gap-4"><dt style={{ color: 'var(--subtle)' }}>Real-funds payments</dt><dd>{ACTIVE_NETWORK.isTestnet ? 'Test network only' : ACTIVE_NETWORK.paymentsEnabled ? 'Enabled by operator' : 'Disabled until independently verified'}</dd></div>
          </dl>
        </section>

        <section className="card">
          <h2 className="mb-4 flex items-center gap-2 text-xl font-semibold"><ServerCog className="size-5" style={{ color: 'var(--blue)' }} /> Backend status</h2>
          {health.isLoading ? <Spinner /> : health.error ? <Notice tone="danger">The PayLink backend is unreachable. Verified payment history and link details are unavailable until it is running (bun run server).</Notice> : (
            <dl className="grid gap-3 text-sm">
              <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>Indexer</dt><dd>{idx?.running ? 'Running' : 'Stopped'}</dd></div>
              <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>Scanned to block</dt><dd className="tabular">{idx?.lastScannedBlock ?? '-'}</dd></div>
              <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>Chain head</dt><dd className="tabular">{idx?.headBlock ?? '-'}</dd></div>
              <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>Blocks behind</dt><dd className="tabular">{idx?.blocksBehind ?? '-'}</dd></div>
              {idx?.lastError && <Notice tone="warn">Last indexer error: {idx.lastError}</Notice>}
            </dl>
          )}
        </section>

        <section className="card">
          <h2 className="mb-1 text-xl font-semibold">Token approvals</h2>
          <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>PayLink asks for the exact amount of each payment, so leftover allowances are normally zero. You can revoke any here.</p>
          <ul className="grid gap-3">{tokens.map((t) => <Approval key={t.address} token={t} />)}</ul>
        </section>

        <section className="card">
          <h2 className="mb-1 text-xl font-semibold">Tracked transactions</h2>
          <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>Transactions submitted from this browser that are still being confirmed. They resume automatically after a refresh.</p>
          {pending.length === 0 ? <p className="text-sm" style={{ color: 'var(--subtle)' }}>Nothing pending.</p> : (
            <>
              <ul className="mb-4 grid gap-2">
                {pending.map((p) => (
                  <li key={p.txHash} className="flex items-center justify-between text-sm">
                    <span>{p.kind === 'pay' ? 'Payment' : 'Link creation'}</span>
                    <a href={explorerTxUrl(p.txHash)} target="_blank" rel="noopener noreferrer" className="mono inline-flex items-center gap-1 text-xs">{shortHash(p.txHash)}<ExternalLink className="size-3" /></a>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn-danger" onClick={() => { clearPending(); toast.success('Stopped tracking local transactions') }}><Trash2 className="size-4" /> Stop tracking</button>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
