import { useEffect, useState } from 'react'
import { buildShareLink } from '@/lib/share'

/** Resolves the shareable URL for a path once (null while the share base is resolving). */
export function useShareLink(path: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return
    let alive = true
    buildShareLink(path)
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setUrl(null))
    return () => {
      alive = false
    }
  }, [path])
  return path ? url : null
}
