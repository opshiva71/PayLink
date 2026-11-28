import { keccak256, toBytes, type Hex } from 'viem'

export interface LinkMetadata {
  title: string
  description: string
}

/** Canonical form hashed onchain: fixed key order, no whitespace. The frontend uses the same function. */
export function canonicalMetadata(meta: LinkMetadata): string {
  return JSON.stringify({ title: meta.title, description: meta.description })
}

export function metadataHash(meta: LinkMetadata): Hex {
  return keccak256(toBytes(canonicalMetadata(meta)))
}

export function validateMetadata(body: Record<string, unknown>): LinkMetadata | null {
  const title = typeof body.title === 'string' ? body.title : ''
  const description = typeof body.description === 'string' ? body.description : ''
  if (title.length < 1 || title.length > 80 || description.length > 280) return null
  return { title, description }
}
