import { Link } from 'react-router-dom'
import { ACTIVE_NETWORK, explorerAddressUrl } from '@/config/network'
import { PageHeader } from '@/components/ui'

const FAQ: { q: string; a: string }[] = [
  { q: 'Does PayLink hold my money?', a: 'No. When a customer pays, the contract moves the tokens straight from their wallet to the recipient address in the same transaction. There is no balance inside PayLink and no withdraw function.' },
  { q: 'What is the difference between fixed and flexible links?', a: 'A fixed link asks for one exact amount. Add "allow partial payments" and customers can pay it in installments until the total is settled. A flexible link lets the payer choose the amount between your optional minimum and maximum, with an optional total cap.' },
  { q: 'What happens when a link expires or is cancelled?', a: 'The contract rejects any new payment. Payments already made are final and stay in your history. You can cancel an unfinished link from its detail page.' },
  { q: 'Why is there an approval step?', a: 'ERC-20 tokens require permission before a contract can move them. PayLink asks for exactly the amount of the payment, never an unlimited allowance. You can review and revoke approvals in Settings.' },
  { q: 'When does a payment show as successful?', a: 'Only after the backend has read the transaction receipt, found the PayLink payment event emitted by the contract, and matched it to the receipt record stored by the contract. Until then the page shows it as pending.' },
  { q: 'I refreshed during a payment. Is it lost?', a: 'No. Your browser remembers the submitted transaction and checks it again when you reopen the page. You can also open the receipt page for the transaction hash at any time.' },
  { q: 'Which assets can I use?', a: 'Only assets on the contract allowlist (currently USDC and EURC). See the Assets page for the live list, including decimals.' },
  { q: 'Is this audited?', a: 'The contract has automated tests and an automated review. It has not had an independent professional audit. On a test network no real funds are involved; on mainnet payments use real, irreversible funds.' },
]

export default function Help() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-8">
      <PageHeader title="Help and documentation" subtitle="Everything you need to create links and get paid." />

      <section className="card mb-5">
        <h2 className="mb-3 text-xl font-semibold">Quick start</h2>
        <ol className="grid list-decimal gap-2 pl-5 text-sm" style={{ color: 'var(--ink-2)' }}>
          <li>Connect a wallet on {ACTIVE_NETWORK.name}. Use <b>Get test USDC</b> in the Arc Studio sidebar for test funds.</li>
          <li>Open <Link className="underline" to="/app/create">Create link</Link>, choose an asset and amount, and confirm in your wallet.</li>
          <li>Share the link or download the QR code from the link page.</li>
          <li>Your customer opens the page, approves the token amount, and pays. The receipt appears once it is verified onchain.</li>
        </ol>
      </section>

      <section className="card mb-5">
        <h2 className="mb-3 text-xl font-semibold">Link statuses</h2>
        <dl className="grid gap-3 text-sm">
          {[
            ['Active', 'Open for payment.'],
            ['Partially paid', 'Some installments received; more are due.'],
            ['Paid', 'Fully paid, or a single-payment link that has been paid.'],
            ['Expired', 'Its deadline passed. No new payments are accepted.'],
            ['Cancelled', 'Closed by its creator.'],
          ].map(([k, v]) => (
            <div key={k} className="flex gap-4"><dt className="w-32 shrink-0 font-semibold">{k}</dt><dd style={{ color: 'var(--muted)' }}>{v}</dd></div>
          ))}
        </dl>
      </section>

      <section className="card mb-5">
        <h2 className="mb-3 text-xl font-semibold">Frequently asked questions</h2>
        <div className="grid gap-2">
          {FAQ.map((f) => (
            <details key={f.q} className="card-inner group">
              <summary className="cursor-pointer list-none text-sm font-semibold">{f.q}</summary>
              <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="mb-3 text-xl font-semibold">For developers</h2>
        <p className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
          The PayLink contract is separate from any token contract. Token addresses are configured in its allowlist, and the app reads them live from the chain.
        </p>
        {ACTIVE_NETWORK.payLinkAddress && (
          <p className="text-sm">
            Contract on {ACTIVE_NETWORK.name}:{' '}
            <a className="mono break-all text-xs underline" href={explorerAddressUrl(ACTIVE_NETWORK.payLinkAddress)} target="_blank" rel="noopener noreferrer">{ACTIVE_NETWORK.payLinkAddress}</a>
          </p>
        )}
      </section>
    </div>
  )
}
