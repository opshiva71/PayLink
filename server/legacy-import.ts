import { existsSync, readFileSync, renameSync } from 'node:fs'
import type { PaymentRecord } from '../src/lib/api'
import { log } from './security'
import type { Repo, RequestRow } from './repo'

interface LegacyStore {
  lastScannedBlock?: string | null
  requests?: Record<string, RequestRow>
  metadata?: Record<string, { title: string; description: string; createdAt?: number }>
  payments?: Record<string, PaymentRecord>
}

/**
 * One-time import of the earlier JSON-file store into the database, so titles saved before the move
 * are not lost. Runs only when the database has no requests yet and the old file exists.
 */
export async function importLegacyJson(repo: Repo, path: string): Promise<{ imported: boolean; requests: number; metadata: number; payments: number }> {
  const none = { imported: false, requests: 0, metadata: 0, payments: 0 }
  if (!existsSync(path) || (await repo.countRequests()) > 0) return none
  let data: LegacyStore
  try {
    data = JSON.parse(readFileSync(path, 'utf8')) as LegacyStore
  } catch {
    log('warn', 'legacy_import_unreadable', { path })
    return none
  }
  const requests = Object.values(data.requests ?? {})
  for (const r of requests) await repo.upsertRequest(r)
  let metadata = 0
  for (const [id, m] of Object.entries(data.metadata ?? {})) {
    const creator = data.requests?.[id]?.merchant
    if (!creator) continue // creator unknown: skip rather than guess ownership
    const seconds = m.createdAt ? Math.floor(m.createdAt / 1000) : Math.floor(Date.now() / 1000)
    await repo.insertMetadata(id, creator, { title: m.title, description: m.description }, seconds)
    metadata++
  }
  const payments = Object.values(data.payments ?? {})
  for (const p of payments) await repo.insertPayment(p)
  renameSync(path, `${path}.imported`)
  log('info', 'legacy_import_done', { requests: requests.length, metadata, payments: payments.length })
  return { imported: true, requests: requests.length, metadata, payments: payments.length }
}
