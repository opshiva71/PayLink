import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ConnectKitButton } from 'connectkit'
import { erc20Abi, type Address, type Hex } from 'viem'
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from 'wagmi'
import { CheckCircle2, ExternalLink, ShieldCheck, Wallet } from 'lucide-react'
import { AmountInput } from '@/components/form'
import { Notice, Spinner, TokenGlyph } from '@/components/ui'
import { ACTIVE_NETWORK, explorerTxUrl, paymentsBlockedReason, requirePayLinkAddress } from '@/config/network'
import { payLinkContract, type TokenOption } from '@/hooks/usePayLink'
import { ApiError, api, type RequestData } from '@/lib/api'
import { isUserRejection, parseOnchainError } from '@/lib/errors'
import { formatToken, parseToken, unixNow } from '@/lib/format'
import { addPending, listPending, removePending } from '@/lib/pending'

type Phase = 'idle' | 'approve-wallet' | 'approve-confirm' | 'pay-wallet' | 'verifying'

const MAX_UINT256 = 2n ** 256n - 1n

function findPendingPayment(id: Hex): Hex | null {
  const p = listPending().find((x) => x.kind === 'pay' && x.requestId?.toLowerCase() === id.toLowerCase() && x.chainId === ACTIVE_NETWORK.chainId)
  return p?.txHash ?? null
}

interface Props {
  id: Hex
  request: RequestData
  remaining: bigint
  token: TokenOption | undefined
}

export function PayPanel({ id, request, remaining, token }: Props) {
  const { address, isConnected, chainId } = useAccount()
  const client = usePublicClient({ chainId: ACTIVE_NETWORK.chainId })
  const { writeContractAsync } = useWriteContract()
  const { switchChainAsync } = useSwitchChain()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [resumeHash] = useState<Hex | null>(() => findPendingPayment(id))
  const [phase, setPhase] = useState<Phase>(resumeHash ? 'verifying' : 'idle')
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState<Hex | null>(resumeHash)
  const [stalled, setStalled] = useState(false)
  const verifying = useRef(false)

  const decimals = request.tokenDecimals
  const symbol = token?.symbol ?? ''
  const fixedExact = request.amount > 0n && !request.allowPartial
  const wrongChain = isConnected && chainId !== ACTIVE_NETWORK.chainId
  const isRecipient = address?.toLowerCase() === request.recipient.toLowerCase()

  const amount = useMemo<bigint | null>(() => (fixedExact ? request.amount : input ? parseToken(input, decimals) : null), [fixedExact, request.amount, input, decimals])

  const balance = useReadContract({ address: request.token, abi: erc20Abi, functionName: 'balanceOf', args: [address as Address], chainId: ACTIVE_NETWORK.chainId, query: { enabled: Boolean(address), refetchInterval: 8000 } })
  const allowance = useReadContract({ address: request.token, abi: erc20Abi, functionName: 'allowance', args: [address as Address, requirePayLinkAddress()], chainId: ACTIVE_NETWORK.chainId, query: { enabled: Boolean(address), refetchInterval: 8000 } })

  const minimum = request.minPayment === 0n ? 1n : request.minPayment
  const limitError = useMemo<string | null>(() => {
    if (fixedExact) return null
    if (!input) return null
    if (amount === null) return `Enter a valid amount (up to ${decimals} decimals).`
    if (amount === 0n) return 'Enter an amount greater than zero.'
    if (remaining !== MAX_UINT256 && amount > remaining) return `That is more than the ${formatToken(remaining, decimals)} still owed.`
    if (amount < minimum && amount !== remaining) return `Minimum payment is ${formatToken(minimum, decimals)} ${symbol}.`
    if (request.maxPayment > 0n && amount > request.maxPayment) return `Maximum payment is ${formatToken(request.maxPayment, decimals)} ${symbol}.`
    return null
  }, [fixedExact, input, amount, remaining, minimum, request.maxPayment, decimals, symbol])

  const enough = balance.data !== undefined && amount !== null ? balance.data >= amount : true
  const needsApproval = amount !== null && allowance.data !== undefined && allowance.data < amount
  const busy = phase !== 'idle'
  const blockedReason = paymentsBlockedReason()
  const ready = !blockedReason && Boolean(token?.enabled) && amount !== null && amount > 0n && !limitError && !isRecipient

  const verifyUntilDone = useCallback(
    async (hash: Hex, paidAmount?: bigint) => {
      if (verifying.current) return
      verifying.current = true
      try {
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            await api.verify(hash, { requestId: id, payer: address, recipient: request.recipient, token: request.token, amount: paidAmount?.toString() })
            removePending(hash)
            await queryClient.invalidateQueries()
            void navigate(`/receipt/${hash}`)
            return
          } catch (err) {
            if (err instanceof ApiError && (err.status === 202 || err.status === 0 || err.status >= 500)) {
              if (attempt === 5) throw err
              await new Promise((r) => setTimeout(r, 1500))
              continue
            }
            throw err
          }
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 202 || err.status === 0 || err.status >= 500)) {
          setStalled(true) // hash stays in storage; verification resumes after refresh
        } else {
          removePending(hash)
          setSubmitted(null)
          setError(err instanceof ApiError && err.code === 'reverted' ? 'The transaction failed onchain. Nothing was charged.' : 'The transaction could not be verified as a PayLink payment.')
        }
        setPhase('idle')
      } finally {
        verifying.current = false
      }
    },
    [navigate, queryClient, id, address, request.recipient, request.token],
  )

  // Transaction recovery: pick up a payment that was submitted before a refresh.
  useEffect(() => {
    if (!resumeHash) return
    const timer = setTimeout(() => void verifyUntilDone(resumeHash), 0)
    return () => clearTimeout(timer)
  }, [resumeHash, verifyUntilDone])

  async function ensureChain() {
    if (chainId !== ACTIVE_NETWORK.chainId) await switchChainAsync({ chainId: ACTIVE_NETWORK.chainId })
  }

  async function approve() {
    if (!client || !address || amount === null) return
    setError(null)
    try {
      await ensureChain()
      setPhase('approve-wallet')
      // Exact-amount approval: PayLink never gets an open-ended allowance.
      const hash = await writeContractAsync({ address: request.token, abi: erc20Abi, functionName: 'approve', args: [requirePayLinkAddress(), amount], chainId: ACTIVE_NETWORK.chainId })
      setPhase('approve-confirm')
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('reverted')
      await allowance.refetch()
    } catch (err) {
      if (!isUserRejection(err)) setError(parseOnchainError(err))
    } finally {
      setPhase('idle')
    }
  }

  async function pay() {
    if (!client || !address || amount === null) return
    setError(null)
    try {
      await ensureChain()
      setPhase('pay-wallet')
      await client.simulateContract({ ...payLinkContract(), functionName: 'pay', args: [id, amount], account: address })
      const hash = await writeContractAsync({ ...payLinkContract(), functionName: 'pay', args: [id, amount] })
      addPending({ kind: 'pay', txHash: hash, chainId: ACTIVE_NETWORK.chainId, submittedAt: unixNow() * 1000, requestId: id })
      setSubmitted(hash)
      setPhase('verifying')
      await verifyUntilDone(hash, amount ?? undefined)
    } catch (err) {
      setPhase('idle')
      if (!isUserRejection(err)) setError(parseOnchainError(err))
    }
  }

  const ctaKind: 'switch' | 'approve' | 'pay' | null = !isConnected ? null : wrongChain ? 'switch' : needsApproval ? 'approve' : 'pay'
  const amountText = amount !== null && amount > 0n ? formatToken(amount, decimals) : ''
  const ctaLabel = ctaKind === 'switch' ? `Switch to ${ACTIVE_NETWORK.name}` : ctaKind === 'approve' ? `Approve ${amountText} ${symbol}` : `Pay ${amountText} ${symbol}`
  const ctaDisabled = ctaKind !== 'switch' && (!ready || !enough)

  function onCta() {
    if (ctaKind === 'switch') void ensureChain()
    else if (ctaKind === 'approve') void approve()
    else if (ctaKind === 'pay') void pay()
  }

  const phaseText: Partial<Record<Phase, string>> = {
    'approve-wallet': 'Confirm the approval in your wallet…',
    'approve-confirm': 'Waiting for the approval to confirm…',
    'pay-wallet': 'Confirm the payment in your wallet…',
        verifying: 'Verifying the payment onchain…',
  }

  return (
    <div className="card">
      <h2 className="mb-4 text-xl font-semibold">Pay</h2>

      {fixedExact ? (
        <div className="card-inner mb-4">
          <p className="label">Amount due</p>
          <p className="display flex items-center gap-2 text-4xl font-bold tabular">
            {token && <TokenGlyph symbol={token.symbol} size={30} />}
            {formatToken(request.amount, decimals)} <span className="text-xl" style={{ color: 'var(--subtle)' }}>{symbol}</span>
          </p>
        </div>
      ) : (
        <div className="card-inner mb-4">
          <p className="label">Amount to pay</p>
          <AmountInput value={input} onChange={setInput} symbol={symbol} />
          <div className="mt-2 flex items-center justify-between text-xs" style={{ color: 'var(--subtle)' }}>
            <span>{limitError ? <span style={{ color: 'var(--danger)' }}>{limitError}</span> : `Min ${formatToken(minimum, decimals)}${request.maxPayment > 0n ? ` · Max ${formatToken(request.maxPayment, decimals)}` : ''}`}</span>
            {remaining !== MAX_UINT256 && remaining > 0n && (
              <button type="button" className="font-semibold" style={{ color: '#a9c3ff' }} onClick={() => setInput(formatToken(request.maxPayment > 0n && request.maxPayment < remaining ? request.maxPayment : remaining, decimals).replace(/,/g, ''))}>
                Pay {formatToken(request.maxPayment > 0n && request.maxPayment < remaining ? request.maxPayment : remaining, decimals)}
              </button>
            )}
          </div>
        </div>
      )}

      <ul className="mb-4 grid gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
        {[
          [!wrongChain || !isConnected, `Network: ${ACTIVE_NETWORK.name}`],
          [Boolean(token?.enabled), token?.enabled ? `Asset ${symbol} is approved by PayLink` : 'Asset is not approved'],
          [!isRecipient, isRecipient ? 'You cannot pay your own link' : 'Funds go directly to the recipient shown above'],
        ].map(([ok, text]) => (
          <li key={String(text)} className="flex items-center gap-2">
            <ShieldCheck className="size-3.5" style={{ color: ok ? 'var(--success)' : 'var(--danger)' }} /> {String(text)}
          </li>
        ))}
      </ul>

      {isConnected && balance.data !== undefined && (
        <p className="mb-3 text-xs tabular" style={{ color: enough ? 'var(--subtle)' : 'var(--danger)' }}>
          Your balance: {formatToken(balance.data, decimals)} {symbol}{!enough && ' (not enough for this payment)'}
        </p>
      )}

      {blockedReason && <div className="mb-3"><Notice tone="warn">{blockedReason}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="danger">{error}</Notice></div>}

      {busy || stalled ? (
        <div className="card-inner flex items-center gap-3 text-sm">
          {busy && <Spinner />}
          <div>
            <p className="font-semibold">{stalled ? 'Still verifying' : phaseText[phase]}</p>
            {stalled && <p className="text-xs" style={{ color: 'var(--muted)' }}>Your transaction was sent. It is safe to refresh: verification resumes automatically.</p>}
            {submitted && <a href={explorerTxUrl(submitted)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs" style={{ color: '#a9c3ff' }}>View transaction <ExternalLink className="size-3" /></a>}
          </div>
          {stalled && submitted && <button type="button" className="btn-ghost ml-auto !min-h-[38px]" onClick={() => { setStalled(false); setPhase('verifying'); void verifyUntilDone(submitted) }}>Retry</button>}
        </div>
      ) : !isConnected ? (
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button type="button" className="btn-primary w-full" onClick={show}><Wallet className="size-4" /> Connect wallet to pay</button>
          )}
        </ConnectKitButton.Custom>
      ) : (
        ctaKind && (
          <button type="button" className="btn-primary w-full" disabled={ctaDisabled} onClick={onCta}>
            {ctaKind === 'approve' ? <CheckCircle2 className="size-4" /> : null}
            {ctaLabel.trim()}
          </button>
        )
      )}
      {needsApproval && !wrongChain && isConnected && !busy && (
        <p className="hint text-center">Step 1 of 2: allow PayLink to move exactly this amount. Then confirm the payment.</p>
      )}
    </div>
  )
}
