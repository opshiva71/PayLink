import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ConnectKitButton } from 'connectkit'
import { CheckCircle2, ShieldCheck, Wallet } from 'lucide-react'
import { useAccount, useSwitchChain } from 'wagmi'
import { Notice, Spinner } from '@/components/ui'
import { ACTIVE_NETWORK } from '@/config/network'
import { shortAddress } from '@/lib/format'

/** Only same-origin app paths are accepted as a post-connect destination. */
const safeNext = (value: string | null) => (value && /^\/(app|pay|receipt|help)(\/|$)/.test(value) ? value : '/app')

export default function ConnectPage() {
  const { address, isConnected, chainId } = useAccount()
  const { switchChain, isPending } = useSwitchChain()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const next = safeNext(params.get('next'))
  const onRightChain = chainId === ACTIVE_NETWORK.chainId

  useEffect(() => {
    if (isConnected && onRightChain) void navigate(next, { replace: true })
  }, [isConnected, onRightChain, navigate, next])

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="card text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-grad)' }}>
          <Wallet className="size-6 text-white" />
        </div>
        <h1 className="text-3xl font-bold">Connect your wallet</h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
          PayLink never asks for your keys. You approve each action in your own wallet.
        </p>

        <div className="mt-6 grid gap-3">
          <ConnectKitButton.Custom>
            {({ isConnected: connected, show }) => (
              <button type="button" onClick={show} className="btn-primary w-full">
                <Wallet className="size-4" />
                {connected ? `Connected: ${address ? shortAddress(address) : ''}` : 'Choose a wallet'}
              </button>
            )}
          </ConnectKitButton.Custom>

          {isConnected && !onRightChain && (
            <>
              <Notice tone="warn">Your wallet is on a different network. Switch to {ACTIVE_NETWORK.name} to continue.</Notice>
              <button type="button" className="btn-ghost w-full" disabled={isPending} onClick={() => switchChain({ chainId: ACTIVE_NETWORK.chainId })}>
                {isPending && <Spinner />} Switch to {ACTIVE_NETWORK.name}
              </button>
            </>
          )}
          {isConnected && onRightChain && (
            <p className="flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--success)' }}>
              <CheckCircle2 className="size-4" /> Connected on {ACTIVE_NETWORK.name}
            </p>
          )}
        </div>

        <p className="mt-6 flex items-start gap-2 text-left text-xs" style={{ color: 'var(--subtle)' }}>
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          Need test funds? Use the Get test USDC button in the Arc Studio sidebar to fund your wallet on {ACTIVE_NETWORK.name}.
        </p>
      </div>
    </div>
  )
}
