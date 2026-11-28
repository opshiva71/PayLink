import { Link, Outlet } from 'react-router-dom'
import { Logo } from '@/components/ui'
import { NetworkPill, WalletButton } from '@/components/wallet'

/** Layout for pages anyone can open without connecting: landing, help, public payment pages, receipts. */
export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 backdrop-blur-xl" style={{ background: 'rgba(7,13,31,0.72)' }}>
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link to="/" aria-label="PayLink home"><Logo /></Link>
          <nav className="hidden items-center gap-6 text-sm sm:flex" style={{ color: 'var(--muted)' }}>
            <Link className="hover:text-white" to="/help">Help</Link>
            <Link className="btn-primary !min-h-[38px] !px-4" to="/app" style={{ color: '#fff' }}>Open app</Link>
            <Link className="hover:text-white" to="/app">Dashboard</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link className="btn-primary !min-h-[40px] !px-4 sm:hidden" to="/app">Open app</Link>
            <span className="hidden sm:block"><NetworkPill /></span>
            <WalletButton compact />
          </div>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="px-4 py-8 text-center text-xs" style={{ color: 'var(--subtle)' }}>
        PayLink moves funds directly from payer to recipient. It never holds your money.
      </footer>
    </div>
  )
}
