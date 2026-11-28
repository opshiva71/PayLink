import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, ExternalLink } from 'lucide-react'
import type { TokenOption } from '@/hooks/usePayLink'
import type { PaymentRecord } from '@/lib/api'
import { formatDateTime, formatToken, shortAddress } from '@/lib/format'
import { explorerTxUrl } from '@/config/network'
import { TokenGlyph } from '@/components/ui'

interface Props {
  payments: PaymentRecord[]
  tokens: TokenOption[]
  titles?: Record<string, string>
  /** 'received' shows the payer; 'sent' shows the recipient. */
  perspective: 'received' | 'sent'
}

export function PaymentList({ payments, tokens, titles, perspective }: Props) {
  return (
    <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
      {payments.map((p) => {
        const token = tokens.find((t) => t.address.toLowerCase() === p.token.toLowerCase())
        const title = titles?.[p.requestId.toLowerCase()]
        const Icon = perspective === 'received' ? ArrowDownLeft : ArrowUpRight
        return (
          <li key={p.key} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0" style={{ borderColor: 'var(--border)' }}>
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: perspective === 'received' ? 'rgba(111,224,160,0.12)' : 'rgba(79,140,255,0.14)', color: perspective === 'received' ? 'var(--success)' : '#8fb4ff' }}>
                <Icon className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{title ?? 'Payment'}</p>
                <p className="mono truncate text-xs" style={{ color: 'var(--subtle)' }}>
                  {perspective === 'received' ? `from ${shortAddress(p.payer)}` : `to ${shortAddress(p.recipient)}`} · {formatDateTime(p.timestamp)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="flex items-center justify-end gap-1.5 text-sm font-semibold tabular">
                  {perspective === 'received' ? '+' : '-'}
                  {token ? formatToken(BigInt(p.amount), token.decimals) : p.amount}
                  {token && <TokenGlyph symbol={token.symbol} size={16} />}
                  {token?.symbol}
                </p>
                <p className="text-[11px]" style={{ color: 'var(--success)' }}>Verified onchain</p>
              </div>
              <Link to={`/receipt/${p.txHash}`} className="btn-ghost !min-h-[36px] !px-3 text-xs">Receipt</Link>
              <a href={explorerTxUrl(p.txHash)} target="_blank" rel="noopener noreferrer" className="btn-ghost !min-h-[36px] !px-2.5" aria-label="View transaction on explorer">
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
