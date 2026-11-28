import { ConnectKitButton } from 'connectkit'
import { AlertTriangle, LogOut, Wallet } from 'lucide-react'
import { useAccount, useDisconnect, useSwitchChain } from 'wagmi'
import { ACTIVE_NETWORK } from '@/config/network'
import { shortAddress } from '@/lib/format'
import { Spinner } from '@/components/ui'

export function WalletButton({ compact }: { compact?: boolean }) {
  const { disconnect } = useDisconnect()
  return (
    <ConnectKitButton.Custom>
      {({ isConnected, isConnecting, show, address }) =>
        isConnected && address ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={show} className="btn-ghost !min-h-[40px] !px-3.5 mono !text-[13px]">
              <span className="size-2 rounded-full" style={{ background: 'var(--success)' }} />
              {shortAddress(address)}
            </button>
            {!compact && (
              <button type="button" onClick={() => disconnect()} className="btn-ghost !min-h-[40px] !px-3" aria-label="Disconnect wallet">
                <LogOut className="size-4" />
              </button>
            )}
          </div>
        ) : (
          <button type="button" onClick={show} disabled={isConnecting} className="btn-primary !min-h-[40px] !px-4">
            {isConnecting ? <Spinner /> : <Wallet className="size-4" />}
            {isConnecting ? 'Connecting' : 'Connect wallet'}
          </button>
        )
      }
    </ConnectKitButton.Custom>
  )
}

/** Shown whenever the connected wallet is not on the PayLink network. Blocks nothing silently: it offers the switch. */
export function NetworkBanner() {
  const { isConnected, chainId } = useAccount()
  const { switchChain, isPending } = useSwitchChain()
  if (!isConnected || chainId === ACTIVE_NETWORK.chainId) return null
  return (
    <div
      role="alert"
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm"
      style={{ background: 'rgba(245,194,107,0.09)', border: '1px solid rgba(245,194,107,0.3)', color: 'var(--warn)' }}
    >
      <span className="flex items-center gap-2">
        <AlertTriangle className="size-4 shrink-0" />
        Your wallet is on the wrong network. PayLink runs on {ACTIVE_NETWORK.name}.
      </span>
      <button
        type="button"
        className="btn-ghost !min-h-[38px] !px-3.5"
        disabled={isPending}
        onClick={() => switchChain({ chainId: ACTIVE_NETWORK.chainId })}
      >
        {isPending ? <Spinner /> : null}
        Switch to {ACTIVE_NETWORK.name}
      </button>
    </div>
  )
}

export function NetworkPill() {
  return (
    <span className="badge" style={{ background: 'var(--surface)', color: 'var(--ink-2)' }}>
      <span className="size-1.5 rounded-full" style={{ background: ACTIVE_NETWORK.isTestnet ? 'var(--warn)' : 'var(--success)' }} />
      {ACTIVE_NETWORK.name}
    </span>
  )
}
