import { useState, type ReactNode } from 'react'
import { Check, Copy, Loader2 } from 'lucide-react'
import { TokenEURC, TokenUSDC } from '@web3icons/react'
import { toast } from 'sonner'
import { RequestStatus, type RequestStatusValue } from '@/lib/api'
import { shortAddress } from '@/lib/format'

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
        <defs>
          <linearGradient id="plg" x1="0" y1="0" x2="32" y2="32">
            <stop stopColor="#4f8cff" />
            <stop offset="1" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="10" fill="url(#plg)" />
        <path d="M10 22V10h6.2a3.8 3.8 0 0 1 0 7.6H13" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M19.5 20.5l3-3m0 0l-3-3m3 3h-5" stroke="#fff" strokeOpacity=".75" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="display text-lg font-bold">PayLink</span>
    </span>
  )
}

const STATUS_STYLE: Record<number, { label: string; color: string; bg: string }> = {
  [RequestStatus.Active]: { label: 'Active', color: '#8fb4ff', bg: 'rgba(79,140,255,0.14)' },
  [RequestStatus.Completed]: { label: 'Paid', color: 'var(--success)', bg: 'rgba(111,224,160,0.12)' },
  [RequestStatus.Expired]: { label: 'Expired', color: 'var(--warn)', bg: 'rgba(245,194,107,0.12)' },
  [RequestStatus.Cancelled]: { label: 'Cancelled', color: 'var(--subtle)', bg: 'rgba(255,255,255,0.06)' },
  [RequestStatus.None]: { label: 'Unknown', color: 'var(--subtle)', bg: 'rgba(255,255,255,0.06)' },
}

export function StatusBadge({ status, partial }: { status: RequestStatusValue; partial?: boolean }) {
  const s = STATUS_STYLE[status] ?? STATUS_STYLE[RequestStatus.None]
  const label = status === RequestStatus.Active && partial ? 'Partially paid' : s.label
  return (
    <span className="badge" style={{ color: s.color, background: s.bg, borderColor: 'transparent' }}>
      <span className="size-1.5 rounded-full" style={{ background: s.color }} />
      {label}
    </span>
  )
}

export function TokenGlyph({ symbol, size = 20 }: { symbol: string; size?: number }) {
  if (symbol === 'USDC') return <TokenUSDC variant="branded" size={size} />
  if (symbol === 'EURC') return <TokenEURC variant="branded" size={size} />
  return (
    <span
      className="inline-flex items-center justify-center rounded-full text-[10px] font-bold"
      style={{ width: size, height: size, background: 'var(--surface-strong)', color: 'var(--ink-2)' }}
    >
      {symbol.slice(0, 1)}
    </span>
  )
}

export function Spinner({ className = 'size-4' }: { className?: string }) {
  return <Loader2 className={`${className} animate-spin`} aria-label="Loading" />
}

export function CopyButton({ text, label = 'Copy', disabled }: { text: string; label?: string; disabled?: boolean }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      disabled={disabled}
      className="btn-ghost !min-h-[40px] !px-3.5"
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => {
            setDone(true)
            toast.success('Copied')
            setTimeout(() => setDone(false), 1500)
          },
          () => toast.error('Copy failed. Select the text and copy manually.'),
        )
      }}
    >
      {done ? <Check className="size-4" /> : <Copy className="size-4" />}
      {done ? 'Copied' : label}
    </button>
  )
}

export function AddressText({ address, full }: { address: string; full?: boolean }) {
  return (
    <span className="mono text-[13px]" title={address}>
      {full ? address : shortAddress(address)}
    </span>
  )
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-bold sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-xl text-sm" style={{ color: 'var(--muted)' }}>{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function StatTile({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card !p-4 sm:!p-5">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase" style={{ color: 'var(--subtle)', letterSpacing: '0.08em' }}>
        {icon}
        {label}
      </div>
      <div className="display text-2xl font-bold tabular sm:text-3xl">{value}</div>
      {sub && <div className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{sub}</div>}
    </div>
  )
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 py-12 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl" style={{ background: 'var(--surface-strong)', color: 'var(--blue)' }}>
        {icon}
      </div>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="max-w-sm text-sm" style={{ color: 'var(--muted)' }}>{body}</p>
      {action}
    </div>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'danger' | 'success'; children: ReactNode }) {
  const colors = {
    info: ['rgba(79,140,255,0.10)', 'rgba(79,140,255,0.28)', '#a9c3ff'],
    warn: ['rgba(245,194,107,0.09)', 'rgba(245,194,107,0.3)', 'var(--warn)'],
    danger: ['rgba(242,112,127,0.09)', 'rgba(242,112,127,0.3)', 'var(--danger)'],
    success: ['rgba(111,224,160,0.09)', 'rgba(111,224,160,0.3)', 'var(--success)'],
  }[tone]
  return (
    <div role="status" className="rounded-2xl px-4 py-3 text-sm" style={{ background: colors[0], border: `1px solid ${colors[1]}`, color: colors[2] }}>
      {children}
    </div>
  )
}
