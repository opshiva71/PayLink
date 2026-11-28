import { useState } from 'react'
import { erc20Abi, isAddress, keccak256, toBytes, type Address, type Hex } from 'viem'
import { useAccount, usePublicClient, useReadContract, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { ExternalLink, PauseCircle, PlayCircle, ShieldAlert } from 'lucide-react'
import { Notice, PageHeader, Spinner, TokenGlyph } from '@/components/ui'
import { ACTIVE_NETWORK, explorerAddressUrl } from '@/config/network'
import { payLinkContract, useTokens } from '@/hooks/usePayLink'
import { isUserRejection, parseOnchainError } from '@/lib/errors'
import { formatToken, shortAddress } from '@/lib/format'

const TOKEN_MANAGER_ROLE = keccak256(toBytes('TOKEN_MANAGER_ROLE'))
const PAUSER_ROLE = keccak256(toBytes('PAUSER_ROLE'))

function Balance({ token, decimals }: { token: Address; decimals: number }) {
  const { address } = useAccount()
  const { data } = useReadContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [address as Address], chainId: ACTIVE_NETWORK.chainId, query: { enabled: Boolean(address), refetchInterval: 10000 } })
  return <span className="tabular">{data === undefined ? '…' : formatToken(data, decimals)}</span>
}

export default function Assets() {
  const { address } = useAccount()
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })
  const { writeContractAsync } = useWriteContract()
  const { tokens, isLoading, refetch } = useTokens()
  const [newToken, setNewToken] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const isManager = useReadContract({ ...payLinkContract(), functionName: 'hasRole', args: [TOKEN_MANAGER_ROLE, address as Address], query: { enabled: Boolean(address) } })
  const isPauser = useReadContract({ ...payLinkContract(), functionName: 'hasRole', args: [PAUSER_ROLE, address as Address], query: { enabled: Boolean(address) } })
  const paused = useReadContract({ ...payLinkContract(), functionName: 'paused', query: { refetchInterval: 10000 } })

  async function run(key: string, send: (account: Address, c: NonNullable<typeof client>) => Promise<Hex>, done: string) {
    if (!client || !address) return
    setBusy(key)
    try {
      const hash = await send(address, client)
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('reverted')
      toast.success(done)
      setNewToken('')
      await Promise.all([refetch(), paused.refetch()])
    } catch (err) {
      if (!isUserRejection(err)) toast.error(parseOnchainError(err))
    } finally {
      setBusy(null)
    }
  }

  const addToken = (token: Address) =>
    run('add', async (account, c) => {
      await c.simulateContract({ ...payLinkContract(), functionName: 'addToken', args: [token], account })
      return writeContractAsync({ ...payLinkContract(), functionName: 'addToken', args: [token] })
    }, 'Asset added')

  const setEnabled = (token: Address, enabled: boolean) =>
    run(token, async (account, c) => {
      await c.simulateContract({ ...payLinkContract(), functionName: 'setTokenEnabled', args: [token, enabled], account })
      return writeContractAsync({ ...payLinkContract(), functionName: 'setTokenEnabled', args: [token, enabled] })
    }, enabled ? 'Asset enabled' : 'Asset disabled')

  const togglePause = (isPaused: boolean) =>
    run('pause', async (account, c) => {
      const functionName = isPaused ? 'unpause' : 'pause'
      await c.simulateContract({ ...payLinkContract(), functionName, account })
      return writeContractAsync({ ...payLinkContract(), functionName })
    }, isPaused ? 'PayLink resumed' : 'PayLink paused')

  return (
    <div>
      <PageHeader title="Assets" subtitle="Only assets on this allowlist can be used in payment links. Decimals are validated by the contract when an asset is added." />
      {paused.data && <div className="mb-4"><Notice tone="danger">PayLink is paused by its administrator. New links and payments are blocked; you can still cancel your links.</Notice></div>}

      <div className="grid gap-3">
        {isLoading && <div className="flex justify-center py-10"><Spinner className="size-6" /></div>}
        {tokens.map((t) => (
          <div key={t.address} className="card !p-4 sm:!p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <TokenGlyph symbol={t.symbol} size={36} />
                <div>
                  <p className="text-lg font-semibold">{t.symbol}</p>
                  <a href={explorerAddressUrl(t.address)} target="_blank" rel="noopener noreferrer" className="mono inline-flex items-center gap-1 text-xs" style={{ color: 'var(--subtle)' }}>
                    {shortAddress(t.address)} <ExternalLink className="size-3" />
                  </a>
                </div>
              </div>
              <div className="flex items-center gap-5 text-sm">
                <div className="text-right">
                  <p className="text-[11px] uppercase" style={{ color: 'var(--subtle)', letterSpacing: '0.08em' }}>Your balance</p>
                  <Balance token={t.address} decimals={t.decimals} />
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase" style={{ color: 'var(--subtle)', letterSpacing: '0.08em' }}>Decimals</p>
                  <span className="tabular">{t.decimals}</span>
                </div>
                <span className="badge" style={{ color: t.enabled ? 'var(--success)' : 'var(--subtle)', background: t.enabled ? 'rgba(111,224,160,0.12)' : 'rgba(255,255,255,0.06)', borderColor: 'transparent' }}>{t.enabled ? 'Enabled' : 'Disabled'}</span>
                {isManager.data && (
                  <button type="button" className="btn-ghost !min-h-[38px] !px-3.5" disabled={busy !== null} onClick={() => void setEnabled(t.address, !t.enabled)}>
                    {busy === t.address ? <Spinner /> : null}{t.enabled ? 'Disable' : 'Enable'}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      <section className="card mt-5">
        <h2 className="mb-1 flex items-center gap-2 text-xl font-semibold"><ShieldAlert className="size-5" style={{ color: 'var(--blue)' }} /> Administration</h2>
        {isManager.data || isPauser.data ? (
          <div className="mt-3 grid gap-4">
            {isManager.data && (
              <div className="flex flex-wrap gap-2">
                <input className="input mono min-w-[240px] flex-1" placeholder="ERC-20 address to approve (0x…)" value={newToken} onChange={(e) => setNewToken(e.target.value.trim())} spellCheck={false} />
                <button type="button" className="btn-primary" disabled={!isAddress(newToken) || busy !== null} onClick={() => { if (isAddress(newToken)) void addToken(newToken) }}>
                  {busy === 'add' ? <Spinner /> : null} Add asset
                </button>
              </div>
            )}
            {isPauser.data && (
              <div>
                <button type="button" className="btn-danger" disabled={busy !== null} onClick={() => void togglePause(Boolean(paused.data))}>
                  {paused.data ? <PlayCircle className="size-4" /> : <PauseCircle className="size-4" />} {paused.data ? 'Resume PayLink' : 'Emergency pause'}
                </button>
                <p className="hint">Pausing blocks new links and payments. It cannot move or withdraw anyone's funds.</p>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
            Adding assets and pausing are restricted to the contract's administrator roles. The connected wallet does not hold these roles, so this page is read-only for you. The current allowlist is read live from the contract.
          </p>
        )}
      </section>
    </div>
  )
}
