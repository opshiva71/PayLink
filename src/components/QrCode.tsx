import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Download } from 'lucide-react'
import { Spinner } from '@/components/ui'

/** Renders a scannable QR code for a payment URL, with a PNG download. White tile keeps it scannable on dark UI. */
export function QrCode({ value, size = 224, filename = 'paylink-qr' }: { value: string | null; size?: number; filename?: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!value) return
    let alive = true
    QRCode.toDataURL(value, { width: size * 2, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0b1230', light: '#ffffff' } })
      .then((url) => alive && (setDataUrl(url), setFailed(false)))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [value, size])

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center justify-center rounded-2xl bg-white p-2" style={{ width: size + 16, height: size + 16 }}>
        {dataUrl && value ? (
          <img src={dataUrl} alt="QR code for this payment link" width={size} height={size} />
        ) : failed ? (
          <span className="px-4 text-center text-xs text-slate-600">QR code could not be generated.</span>
        ) : (
          <Spinner className="size-5 text-slate-500" />
        )}
      </div>
      <a
        className={`btn-ghost !min-h-[40px] !px-3.5 ${dataUrl ? '' : 'pointer-events-none opacity-40'}`}
        href={dataUrl ?? undefined}
        download={`${filename}.png`}
      >
        <Download className="size-4" />
        Download PNG
      </a>
    </div>
  )
}
