import type { Hex } from 'viem'
import { metadataHash } from '@/lib/metadata'

export interface CachedMeta {
  title: string
  description: string
}

const KEY = 'paylink:meta:v1'

function read(): Record<string, CachedMeta> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedMeta>) : {}
  } catch {
    return {}
  }
}

/** Remembers link text locally so titles survive even if the backend is unavailable. Display-only: onchain data is the source of truth. */
export function cacheMetadata(id: string, meta: CachedMeta) {
  const all = read()
  all[id.toLowerCase()] = { title: meta.title, description: meta.description }
  const entries = Object.entries(all).slice(-500)
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(entries)))
}

/** Returns cached text only if it hashes to the value recorded onchain for that request. */
export function cachedMetadataFor(id: string, onchainHash: Hex): CachedMeta | null {
  const meta = read()[id.toLowerCase()]
  return meta && metadataHash(meta).toLowerCase() === onchainHash.toLowerCase() ? meta : null
}
