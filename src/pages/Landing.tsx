import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, BadgeCheck, CalendarClock, Coins, Layers, QrCode, ReceiptText, ShieldCheck, Split, Zap } from 'lucide-react'
import { ACTIVE_NETWORK } from '@/config/network'

const FEATURES = [
  { icon: Zap, title: 'Smart payment links', body: 'One URL per request. Fixed price or let the payer choose, with your own minimum and maximum.' },
  { icon: QrCode, title: 'QR-code payments', body: 'Every link ships with a scannable QR you can download for invoices, counters, or print.' },
  { icon: CalendarClock, title: 'Expiring requests', body: 'Set a deadline. The contract itself refuses payments after it passes.' },
  { icon: Split, title: 'Partial payments', body: 'Let customers pay in installments until the full amount is settled, or cap a flexible link.' },
  { icon: Coins, title: 'Approved assets only', body: 'Payments are limited to an allowlist of ERC-20 assets with validated decimals.' },
  { icon: ReceiptText, title: 'Onchain receipts', body: 'Each payment writes payer, recipient, amount, asset and time to the contract.' },
  { icon: BadgeCheck, title: 'Verified before shown', body: 'A payment only turns green after its receipt and contract event are checked.' },
  { icon: Layers, title: 'Merchant analytics', body: 'Volume, unique payers and link performance, computed from verified payments only.' },
]

const STEPS = [
  { n: '01', title: 'Create', body: 'Connect your wallet, pick an asset and amount, and publish the request onchain.' },
  { n: '02', title: 'Share', body: 'Send the link or QR. Your customer sees the exact amount, recipient and asset.' },
  { n: '03', title: 'Get paid', body: 'Funds go straight from their wallet to yours. You get a verified receipt.' },
]

export default function Landing() {
  return (
    <div>
      <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-8 sm:pt-16 lg:grid-cols-[1.15fr_1fr]">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <span className="badge mb-5" style={{ background: 'var(--surface)', color: 'var(--ink-2)' }}>
            <span className="size-1.5 rounded-full" style={{ background: ACTIVE_NETWORK.isTestnet ? 'var(--warn)' : 'var(--success)' }} />
            Live on {ACTIVE_NETWORK.name}
          </span>
          <h1 className="text-5xl font-bold leading-[1.02] sm:text-6xl">
            Get paid with <span style={{ backgroundImage: 'var(--accent-grad)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>a link</span>.
          </h1>
          <p className="mt-5 max-w-xl text-base sm:text-lg" style={{ color: 'var(--muted)' }}>
            PayLink turns any invoice, tip jar or checkout into a shareable payment request on Arc. Customers pay in USDC or EURC, funds settle directly to your wallet, and every payment is verified onchain.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/app/create" className="btn-primary !px-6">
              Create a payment link <ArrowRight className="size-4" />
            </Link>
            <a href="#how" className="btn-ghost !px-6">How it works</a>
          </div>
          <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 text-sm">
            {[
              ['Direct', 'payer to recipient'],
              ['Zero', 'funds held by PayLink'],
              ['Onchain', 'receipt for every payment'],
            ].map(([a, b]) => (
              <div key={a}>
                <dt className="display text-xl font-bold">{a}</dt>
                <dd className="mt-0.5 text-xs" style={{ color: 'var(--subtle)' }}>{b}</dd>
              </div>
            ))}
          </dl>
        </motion.div>

        <motion.div className="card relative overflow-hidden" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1 }}>
          <div className="absolute -right-16 -top-16 size-48 rounded-full blur-3xl" style={{ background: 'rgba(139,92,246,0.28)' }} />
          <p className="label">Payment request</p>
          <div className="card-inner">
            <div className="flex items-center justify-between text-sm">
              <span style={{ color: 'var(--muted)' }}>Pay to</span>
              <span className="mono text-xs" style={{ color: 'var(--ink-2)' }}>merchant wallet</span>
            </div>
            <div className="my-4 h-px" style={{ background: 'var(--border)' }} />
            <div className="display text-4xl font-bold">Amount + asset</div>
            <p className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>Fixed, or flexible within your limits</p>
          </div>
          <ul className="mt-4 grid gap-2 text-sm">
            {['Network, asset and recipient validated before you sign', 'Approve once, pay once, wait for verification', 'Success appears only after onchain confirmation'].map((t) => (
              <li key={t} className="flex items-start gap-2" style={{ color: 'var(--ink-2)' }}>
                <ShieldCheck className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--success)' }} />
                {t}
              </li>
            ))}
          </ul>
        </motion.div>
      </section>

      <section id="how" className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-8">
        <h2 className="text-3xl font-bold sm:text-4xl">Three steps to a paid invoice</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="card">
              <span className="mono text-xs" style={{ color: 'var(--purple)' }}>{s.n}</span>
              <h3 className="mt-2 text-xl font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-8">
        <h2 className="text-3xl font-bold sm:text-4xl">Built for freelancers, creators and shops</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="card !p-5">
              <f.icon className="size-5" style={{ color: 'var(--blue)' }} />
              <h3 className="mt-3 text-base font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-8">
        <div className="card flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between" style={{ background: 'linear-gradient(135deg, rgba(79,140,255,0.14), rgba(139,92,246,0.14))' }}>
          <div>
            <h2 className="text-2xl font-bold sm:text-3xl">{ACTIVE_NETWORK.isTestnet ? `Test it with free ${ACTIVE_NETWORK.name} USDC` : `Live on ${ACTIVE_NETWORK.name}`}</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
              {ACTIVE_NETWORK.isTestnet
                ? 'PayLink is running on a test network. No real funds are involved, and it has not had an independent professional audit.'
                : 'Payments on this network use real funds and cannot be reversed. PayLink has not had an independent professional audit unless one is published by the operator.'}
            </p>
          </div>
          <Link to="/app/create" className="btn-primary shrink-0 !px-6">Open the app</Link>
        </div>
      </section>
    </div>
  )
}
