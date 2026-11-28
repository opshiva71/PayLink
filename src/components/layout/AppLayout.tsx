import { useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BarChart3,
  Coins,
  HelpCircle,
  LayoutDashboard,
  Link2,
  Menu,
  PlusCircle,
  ReceiptText,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useAccount } from 'wagmi'
import { Logo, Spinner } from '@/components/ui'
import { NetworkBanner, NetworkPill, WalletButton } from '@/components/wallet'
import { ACTIVE_NETWORK, paymentsBlockedReason } from '@/config/network'
import { Notice } from '@/components/ui'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

const NAV: NavItem[] = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/app/create', label: 'Create link', icon: PlusCircle },
  { to: '/app/links', label: 'My links', icon: Link2 },
  { to: '/app/history', label: 'Transactions', icon: ReceiptText },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/assets', label: 'Assets', icon: Coins },
  { to: '/app/settings', label: 'Settings', icon: Settings },
  { to: '/help', label: 'Help', icon: HelpCircle },
]

const BOTTOM = NAV.slice(0, 5)

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-[44px] items-center gap-3 rounded-2xl px-3.5 text-sm font-medium transition-colors ${
    isActive ? 'text-white' : 'hover:bg-white/5'
  }`

export function AppLayout() {
  const { isConnected, isConnecting, isReconnecting } = useAccount()
  const location = useLocation()
  const [menu, setMenu] = useState(false)

  if (isConnecting || isReconnecting) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }
  if (!isConnected) return <Navigate to={`/connect?next=${encodeURIComponent(location.pathname)}`} replace />

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[250px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 border-r p-4 lg:flex" style={{ borderColor: 'var(--border)' }}>
        <Link to="/" className="mb-6 px-2 pt-2" aria-label="PayLink home">
          <Logo />
        </Link>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={linkClass}
            style={({ isActive }) => (isActive ? { background: 'var(--surface-strong)', boxShadow: 'inset 2px 0 0 var(--purple)' } : { color: 'var(--muted)' })}
          >
            <n.icon className="size-[18px]" />
            {n.label}
          </NavLink>
        ))}
        <div className="mt-auto px-2 pb-2">
          <NetworkPill />
        </div>
      </aside>

      <div className="min-w-0 pb-24 lg:pb-10">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 backdrop-blur-xl sm:px-8" style={{ background: 'rgba(7,13,31,0.72)' }}>
          <div className="flex items-center gap-3 lg:hidden">
            <Link to="/" aria-label="PayLink home"><Logo size={26} /></Link>
          </div>
          <div className="hidden lg:block"><NetworkPill /></div>
          <div className="flex items-center gap-2">
            <WalletButton compact />
            <button type="button" className="btn-ghost !min-h-[40px] !px-3 lg:hidden" onClick={() => setMenu(true)} aria-label="Open menu">
              <Menu className="size-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-8">
          <NetworkBanner />
          {paymentsBlockedReason() && (
            <div className="mb-5">
              <Notice tone="warn">{paymentsBlockedReason()} Nothing can be created or paid until that changes.</Notice>
            </div>
          )}
          {!ACTIVE_NETWORK.isTestnet && ACTIVE_NETWORK.paymentsEnabled && (
            <div className="mb-5">
              <Notice tone="danger">You are on {ACTIVE_NETWORK.name}. Payments use real funds and cannot be reversed.</Notice>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" style={{ background: 'rgba(7,13,31,0.9)', borderColor: 'var(--border)' }} aria-label="Primary">
        {BOTTOM.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium" style={({ isActive }) => ({ color: isActive ? '#b8a4ff' : 'var(--subtle)' })}>
            <n.icon className="size-5" />
            {n.label.replace('Transactions', 'History').replace('Create link', 'Create')}
          </NavLink>
        ))}
      </nav>

      <AnimatePresence>
        {menu && (
          <motion.div className="fixed inset-0 z-50 flex items-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMenu(false)}>
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
            <motion.div
              className="relative w-full rounded-t-3xl p-5"
              style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="display text-lg font-semibold">Menu</span>
                <button type="button" className="btn-ghost !min-h-[40px] !px-3" onClick={() => setMenu(false)} aria-label="Close menu"><X className="size-4" /></button>
              </div>
              <div className="grid gap-1">
                {NAV.map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setMenu(false)} className={linkClass} style={({ isActive }) => (isActive ? { background: 'var(--surface-strong)' } : { color: 'var(--ink-2)' })}>
                    <n.icon className="size-[18px]" />
                    {n.label}
                  </NavLink>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
