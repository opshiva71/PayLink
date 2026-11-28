import type { ReactNode } from 'react'

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }} role="alert">{error}</p>
      ) : hint ? (
        <p className="hint">{hint}</p>
      ) : null}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl p-1" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border)' }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className="min-h-[40px] rounded-xl px-3 text-sm font-semibold transition-all"
          style={value === o.value ? { background: 'var(--accent-grad)', color: '#fff' } : { color: 'var(--muted)' }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="card-inner flex w-full items-center justify-between gap-4 text-left">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block text-xs" style={{ color: 'var(--subtle)' }}>{hint}</span>}
      </span>
      <span className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{ background: checked ? 'var(--purple)' : 'rgba(255,255,255,0.14)' }}>
        <span className="absolute top-0.5 size-5 rounded-full bg-white transition-all" style={{ left: checked ? 22 : 2 }} />
      </span>
    </button>
  )
}

/** Decimal text input: digits and one dot only. Keeps the raw string so nothing is rounded while typing. */
export function AmountInput({ value, onChange, symbol, placeholder = '0.00', id }: { value: string; onChange: (v: string) => void; symbol: string; placeholder?: string; id?: string }) {
  return (
    <div className="relative">
      <input
        id={id}
        className="input tabular pr-20"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          const v = e.target.value.replace(/,/g, '.')
          if (/^\d*\.?\d*$/.test(v)) onChange(v)
        }}
      />
      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{symbol}</span>
    </div>
  )
}
