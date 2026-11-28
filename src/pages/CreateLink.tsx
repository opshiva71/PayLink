import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { isAddress, parseEventLogs, zeroAddress, type Address, type Hex } from 'viem'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { Info, Link2 } from 'lucide-react'
import { AmountInput, Field, Segmented, Toggle } from '@/components/form'
import { Notice, PageHeader, Spinner, TokenGlyph } from '@/components/ui'
import { ACTIVE_NETWORK, paymentsBlockedReason } from '@/config/network'
import { payLinkAbi } from '@/contracts/payLinkAbi'
import { useNowSeconds } from '@/hooks/useNow'
import { payLinkContract, useTokens } from '@/hooks/usePayLink'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { cacheMetadata } from '@/lib/metadataCache'
import { rememberCreated } from '@/lib/chainData'
import { parseOnchainError, isUserRejection } from '@/lib/errors'
import { parseToken, unixNow } from '@/lib/format'
import { metadataHash } from '@/lib/metadata'
import { addPending, removePending } from '@/lib/pending'
import { loadPrefs } from '@/lib/prefs'

type Mode = 'fixed' | 'flexible'
type Expiry = 'never' | '1h' | '24h' | '7d' | '30d' | 'custom'
type Phase = 'idle' | 'wallet' | 'confirming' | 'saving'

const EXPIRY_SECONDS: Record<Exclude<Expiry, 'never' | 'custom'>, number> = { '1h': 3600, '24h': 86400, '7d': 604800, '30d': 2592000 }

export default function CreateLink() {
  const { address, chainId } = useAccount()
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const { tokens } = useTokens()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const enabledTokens = tokens.filter((t) => t.enabled)
  const [prefs] = useState(loadPrefs)
  const [tokenAddr, setTokenAddr] = useState<Address | ''>(prefs.defaultToken as Address | '')
  const token = enabledTokens.find((t) => t.address === tokenAddr) ?? enabledTokens[0]

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [mode, setMode] = useState<Mode>('fixed')
  const [amount, setAmount] = useState('')
  const [partial, setPartial] = useState(false)
  const [single, setSingle] = useState(false)
  const [minPay, setMinPay] = useState('')
  const [maxPay, setMaxPay] = useState('')
  const [cap, setCap] = useState('')
  const [expiry, setExpiry] = useState<Expiry>(prefs.defaultExpiry)
  const [customExpiry, setCustomExpiry] = useState('')
  const [otherRecipient, setOtherRecipient] = useState(false)
  const [recipient, setRecipient] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)

  const decimals = token?.decimals ?? 0
  const parseField = (value: string) => (value ? parseToken(value, decimals) : 0n)
  const parsed = { amount: parseField(amount), min: parseField(minPay), max: parseField(maxPay), cap: parseField(cap) }
  const nowSec = useNowSeconds()

  const computeExpiry = (nowSeconds: number): bigint => {
    if (expiry === 'never') return 0n
    if (expiry === 'custom') return customExpiry ? BigInt(Math.floor(new Date(customExpiry).getTime() / 1000)) : -1n
    return BigInt(nowSeconds + EXPIRY_SECONDS[expiry])
  }
  const expiresAt = computeExpiry(nowSec)

  const validation = ((): string | null => {
    const blocked = paymentsBlockedReason()
    if (blocked || !ACTIVE_NETWORK.payLinkAddress) return blocked ?? 'PayLink is not deployed on this network.'
    if (!token) return 'No approved assets are available yet.'
    if (title.trim().length < 1) return 'Give the link a title.'
    if (title.length > 80) return 'Title is limited to 80 characters.'
    if (description.length > 280) return 'Description is limited to 280 characters.'
    if (parsed.amount === null || parsed.min === null || parsed.max === null || parsed.cap === null) return `Amounts support up to ${decimals} decimals.`
    if (mode === 'fixed' && parsed.amount === 0n) return 'Enter the amount to collect.'
    const min = parsed.min === 0n ? 1n : parsed.min
    if (mode === 'fixed' && partial && min > parsed.amount) return 'The minimum payment is higher than the total amount.'
    if (mode === 'flexible' && parsed.cap !== 0n && min > parsed.cap) return 'The minimum payment is higher than the total cap.'
    if (parsed.max !== 0n && parsed.max < min) return 'The maximum payment must be at least the minimum.'
    if (mode === 'fixed' && !partial && parsed.max !== 0n && parsed.max < parsed.amount) return 'The maximum must cover the full amount for a one-time payment.'
    if (expiry === 'custom' && expiresAt < 0n) return 'Pick an expiry date and time.'
    if (expiry !== 'never' && expiresAt <= BigInt(nowSec + 60)) return 'The expiry must be at least a minute from now.'
    if (otherRecipient) {
      if (!isAddress(recipient)) return 'Enter a valid recipient address.'
      if (recipient.toLowerCase() === ACTIVE_NETWORK.payLinkAddress.toLowerCase()) return 'The recipient cannot be the PayLink contract.'
    }
    return null
  })()

  const busy = phase !== 'idle'

  async function submit() {
    if (validation || !token || !address || !client) return
    setError(null)
    const meta = { title: title.trim(), description: description.trim() }
    const args = {
      recipient: (otherRecipient ? (recipient as Address) : address) ?? zeroAddress,
      token: token.address,
      amount: mode === 'fixed' ? (parsed.amount as bigint) : 0n,
      minPayment: parsed.min as bigint,
      maxPayment: parsed.max as bigint,
      totalCap: mode === 'flexible' ? (parsed.cap as bigint) : 0n,
      expiresAt: computeExpiry(unixNow()),
      allowPartial: mode === 'fixed' && partial,
      singlePayment: mode === 'flexible' && single,
      metadataHash: metadataHash(meta),
    }
    let hash: Hex | undefined
    try {
      if (chainId !== ACTIVE_NETWORK.chainId) await switchChainAsync({ chainId: ACTIVE_NETWORK.chainId })
      setPhase('wallet')
      await client.simulateContract({ ...payLinkContract(), functionName: 'createRequest', args: [args], account: address })
      hash = await writeContractAsync({ ...payLinkContract(), functionName: 'createRequest', args: [args] })
      addPending({ kind: 'create', txHash: hash, chainId: ACTIVE_NETWORK.chainId, submittedAt: unixNow() * 1000, title: meta.title, description: meta.description })
      setPhase('confirming')
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('reverted')
      const own = receipt.logs.filter((l) => l.address.toLowerCase() === ACTIVE_NETWORK.payLinkAddress?.toLowerCase())
      const [created] = parseEventLogs({ abi: payLinkAbi, eventName: 'PaymentRequestCreated', logs: own })
      if (!created) throw new Error('Creation event not found')
      setPhase('saving')
      rememberCreated(address, { id: created.args.id, txHash: hash, blockNumber: receipt.blockNumber.toString() })
      cacheMetadata(created.args.id, meta)
      try {
        await api.saveMetadata(created.args.id, meta)
        removePending(hash)
      } catch {
        // The link exists onchain. The title is saved in this browser and the transaction stays tracked so it syncs once the backend is back.
        toast.warning('Link created onchain. Its title will sync to the backend when it is reachable.')
      }
      await queryClient.invalidateQueries({ queryKey: ['merchant-requests'] })
      await queryClient.invalidateQueries({ queryKey: ['merchant-payments'] })
      toast.success('Payment link created')
      void navigate(`/app/links/${created.args.id}`, { state: { justCreated: true } })
    } catch (err) {
      setPhase('idle')
      if (isUserRejection(err)) return
      setError(parseOnchainError(err))
    }
  }

  const label = { idle: 'Create payment link', wallet: 'Confirm in your wallet', confirming: 'Waiting for confirmation', saving: 'Saving link details' }[phase]

  return (
    <div>
      <PageHeader title="Create payment link" subtitle="Publish a payment request onchain, then share its link or QR code." />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <form
          className="card grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field label="Title" hint="Shown to your customer. Stored off-chain, but its hash is recorded onchain.">
            <input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Logo design, invoice #1042, tip jar…" />
          </Field>
          <Field label="Description (optional)">
            <textarea className="input min-h-[84px]" value={description} maxLength={280} onChange={(e) => setDescription(e.target.value)} placeholder="What is this payment for?" />
          </Field>

          <Field label="Asset">
            <div className="grid grid-cols-2 gap-2">
              {enabledTokens.map((t) => (
                <button
                  key={t.address}
                  type="button"
                  onClick={() => setTokenAddr(t.address)}
                  className="card-inner flex min-h-[48px] items-center gap-2 !py-2.5 text-sm font-semibold"
                  style={token?.address === t.address ? { borderColor: 'var(--purple)', background: 'rgba(139,92,246,0.12)' } : undefined}
                >
                  <TokenGlyph symbol={t.symbol} /> {t.symbol}
                </button>
              ))}
              {enabledTokens.length === 0 && <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading approved assets…</p>}
            </div>
          </Field>

          <Field label="Amount type">
            <Segmented label="Amount type" value={mode} onChange={setMode} options={[{ value: 'fixed', label: 'Fixed amount' }, { value: 'flexible', label: 'Flexible amount' }]} />
          </Field>

          {mode === 'fixed' ? (
            <>
              <Field label="Amount to collect">
                <AmountInput value={amount} onChange={setAmount} symbol={token?.symbol ?? ''} />
              </Field>
              <Toggle checked={partial} onChange={setPartial} label="Allow partial payments" hint="Customers can pay in installments until the total is settled." />
              {partial && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Minimum per payment" hint="Optional. The final remainder may be smaller."><AmountInput value={minPay} onChange={setMinPay} symbol={token?.symbol ?? ''} /></Field>
                  <Field label="Maximum per payment" hint="Optional."><AmountInput value={maxPay} onChange={setMaxPay} symbol={token?.symbol ?? ''} /></Field>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Minimum payment" hint="Optional."><AmountInput value={minPay} onChange={setMinPay} symbol={token?.symbol ?? ''} /></Field>
                <Field label="Maximum payment" hint="Optional."><AmountInput value={maxPay} onChange={setMaxPay} symbol={token?.symbol ?? ''} /></Field>
              </div>
              <Field label="Total cap" hint="Optional. The link closes once this much has been paid.">
                <AmountInput value={cap} onChange={setCap} symbol={token?.symbol ?? ''} />
              </Field>
              <Toggle checked={single} onChange={setSingle} label="Single payment only" hint="The link closes after the first payment." />
            </>
          )}

          <Field label="Expires">
            <div className="grid gap-2">
              <select className="input" value={expiry} onChange={(e) => setExpiry(e.target.value as Expiry)}>
                <option value="never">Never</option>
                <option value="1h">In 1 hour</option>
                <option value="24h">In 24 hours</option>
                <option value="7d">In 7 days</option>
                <option value="30d">In 30 days</option>
                <option value="custom">Custom date and time</option>
              </select>
              {expiry === 'custom' && <input type="datetime-local" className="input" value={customExpiry} onChange={(e) => setCustomExpiry(e.target.value)} />}
            </div>
          </Field>

          <div>
            <Toggle checked={otherRecipient} onChange={setOtherRecipient} label="Send funds to a different address" hint={`Default: your connected wallet.`} />
            {otherRecipient && (
              <div className="mt-3">
                <input className="input mono" placeholder="0x…" value={recipient} onChange={(e) => setRecipient(e.target.value.trim())} spellCheck={false} />
              </div>
            )}
          </div>

          {error && <Notice tone="danger">{error}</Notice>}
          {(validation && title.length > 0) || paymentsBlockedReason() ? <Notice tone={paymentsBlockedReason() ? 'warn' : 'info'}>{validation}</Notice> : null}

          <button type="submit" className="btn-primary w-full" disabled={busy || Boolean(validation)}>
            {busy ? <Spinner /> : <Link2 className="size-4" />}
            {label}
          </button>
        </form>

        <aside className="grid h-fit gap-4 lg:sticky lg:top-20">
          <div className="card">
            <p className="label">Preview</p>
            <h3 className="text-xl font-semibold">{title.trim() || 'Untitled link'}</h3>
            {description && <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{description}</p>}
            <div className="card-inner mt-4">
              <div className="display text-3xl font-bold tabular">
                {mode === 'fixed' ? amount || '0.00' : 'Any amount'} <span className="text-base" style={{ color: 'var(--subtle)' }}>{token?.symbol}</span>
              </div>
              <ul className="mt-3 grid gap-1 text-xs" style={{ color: 'var(--muted)' }}>
                <li>{mode === 'fixed' ? (partial ? 'Installments allowed' : 'Paid once, in full') : single ? 'One payment, then closed' : 'Multiple payments allowed'}</li>
                <li>{expiry === 'never' ? 'No expiry' : `Expires ${expiry === 'custom' ? customExpiry || '…' : `in ${expiry}`}`}</li>
              </ul>
            </div>
          </div>
          <div className="card-inner flex gap-3 text-xs" style={{ color: 'var(--muted)' }}>
            <Info className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--blue)' }} />
            Creating a link costs a small network fee. Customers pay you directly: PayLink never holds the funds.
          </div>
        </aside>
      </div>
    </div>
  )
}
