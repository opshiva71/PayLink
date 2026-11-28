import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { SQL } from 'bun'
import type { Config } from './config'

export type Db = InstanceType<typeof SQL>

/** Opens Postgres (production) or SQLite (local development / tests) from the same connection-string setting. */
export function openDb(config: Pick<Config, 'databaseUrl' | 'isPostgres'>): Db {
  if (!config.isPostgres && !config.databaseUrl.includes(':memory:')) {
    mkdirSync(dirname(config.databaseUrl.replace(/^sqlite:\/\//, '')), { recursive: true })
  }
  return new SQL(config.databaseUrl)
}

/**
 * Idempotent schema. Every table is scoped by (chain_id, contract) so one database can safely serve
 * several networks or redeployments without mixing records. Portable SQL: runs on SQLite and Postgres.
 */
export async function migrate(db: Db, isPostgres: boolean): Promise<void> {
  if (!isPostgres) {
    await db`PRAGMA journal_mode=WAL`
    await db`PRAGMA busy_timeout=5000`
  }
  await db`CREATE TABLE IF NOT EXISTS requests (
    chain_id BIGINT NOT NULL, contract TEXT NOT NULL, id TEXT NOT NULL,
    merchant TEXT NOT NULL, tx_hash TEXT NOT NULL, block_number BIGINT NOT NULL,
    PRIMARY KEY (chain_id, contract, id))`
  await db`CREATE INDEX IF NOT EXISTS requests_merchant ON requests (chain_id, contract, merchant)`
  await db`CREATE TABLE IF NOT EXISTS metadata (
    chain_id BIGINT NOT NULL, contract TEXT NOT NULL, request_id TEXT NOT NULL,
    creator TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
    visible INTEGER NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
    PRIMARY KEY (chain_id, contract, request_id))`
  await db`CREATE INDEX IF NOT EXISTS metadata_creator ON metadata (chain_id, contract, creator)`
  await db`CREATE TABLE IF NOT EXISTS payments (
    chain_id BIGINT NOT NULL, contract TEXT NOT NULL, key TEXT NOT NULL,
    tx_hash TEXT NOT NULL, log_index INTEGER NOT NULL, block_number BIGINT NOT NULL,
    receipt_id BIGINT NOT NULL, request_id TEXT NOT NULL, payer TEXT NOT NULL,
    recipient TEXT NOT NULL, token TEXT NOT NULL, amount TEXT NOT NULL, total_paid TEXT NOT NULL,
    request_completed INTEGER NOT NULL, timestamp BIGINT NOT NULL, verified_at BIGINT NOT NULL, source TEXT NOT NULL,
    PRIMARY KEY (chain_id, contract, key))`
  await db`CREATE INDEX IF NOT EXISTS payments_tx ON payments (chain_id, contract, tx_hash)`
  await db`CREATE INDEX IF NOT EXISTS payments_request ON payments (chain_id, contract, request_id)`
  await db`CREATE INDEX IF NOT EXISTS payments_payer ON payments (chain_id, contract, payer)`
  await db`CREATE TABLE IF NOT EXISTS scan_state (
    chain_id BIGINT NOT NULL, contract TEXT NOT NULL, last_block BIGINT NOT NULL,
    PRIMARY KEY (chain_id, contract))`
  await db`CREATE TABLE IF NOT EXISTS used_signatures (
    sig_hash TEXT PRIMARY KEY, expires_at BIGINT NOT NULL)`
}
