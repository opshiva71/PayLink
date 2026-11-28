import { getAddress, type Address, type Hex } from 'viem'
import type { LinkMeta, PaymentRecord } from '../src/lib/api'
import type { Db } from './db'

export interface RequestRow {
  id: Hex
  merchant: Address
  txHash: Hex
  blockNumber: string
}

export interface MetadataRow extends LinkMeta {
  creator: Address
  visible: boolean
  createdAt: number
  updatedAt: number
}

type Row = Record<string, unknown>
const num = (v: unknown) => Number(v)
const str = (v: unknown) => String(v)

function toPayment(r: Row): PaymentRecord {
  return {
    key: str(r.key),
    txHash: str(r.tx_hash) as Hex,
    logIndex: num(r.log_index),
    blockNumber: str(r.block_number),
    receiptId: str(r.receipt_id),
    requestId: str(r.request_id) as Hex,
    payer: getAddress(str(r.payer)),
    recipient: getAddress(str(r.recipient)),
    token: getAddress(str(r.token)),
    amount: str(r.amount),
    totalPaid: str(r.total_paid),
    requestCompleted: num(r.request_completed) === 1,
    timestamp: num(r.timestamp),
    verifiedAt: num(r.verified_at),
    source: str(r.source) as PaymentRecord['source'],
  }
}

/** All queries are scoped to one (chain, contract) pair, so records of different deployments never mix. */
export class Repo {
  private readonly contract: string
  constructor(
    private readonly db: Db,
    private readonly chainId: number,
    contract: string,
  ) {
    this.contract = contract.toLowerCase()
  }

  async ping(): Promise<void> {
    await this.db`SELECT 1 AS ok`
  }

  // ---- requests ----
  async upsertRequest(r: RequestRow): Promise<void> {
    await this.db`INSERT INTO requests (chain_id, contract, id, merchant, tx_hash, block_number)
      VALUES (${this.chainId}, ${this.contract}, ${r.id.toLowerCase()}, ${r.merchant.toLowerCase()}, ${r.txHash.toLowerCase()}, ${Number(r.blockNumber)})
      ON CONFLICT (chain_id, contract, id) DO NOTHING`
  }

  async requestsByMerchant(merchant: string, limit = 200): Promise<RequestRow[]> {
    const rows: Row[] = await this.db`SELECT id, merchant, tx_hash, block_number FROM requests
      WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND merchant = ${merchant.toLowerCase()}
      ORDER BY block_number DESC LIMIT ${limit}`
    return rows.map((r) => ({ id: str(r.id) as Hex, merchant: getAddress(str(r.merchant)), txHash: str(r.tx_hash) as Hex, blockNumber: str(r.block_number) }))
  }

  async countRequests(): Promise<number> {
    const rows: Row[] = await this.db`SELECT COUNT(*) AS n FROM requests WHERE chain_id = ${this.chainId} AND contract = ${this.contract}`
    return num(rows[0]?.n)
  }

  // ---- metadata ----
  async getMetadata(id: string): Promise<MetadataRow | null> {
    const rows: Row[] = await this.db`SELECT creator, title, description, visible, created_at, updated_at FROM metadata
      WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND request_id = ${id.toLowerCase()}`
    const r = rows[0]
    if (!r) return null
    return { creator: getAddress(str(r.creator)), title: str(r.title), description: str(r.description), visible: num(r.visible) === 1, createdAt: num(r.created_at), updatedAt: num(r.updated_at) }
  }

  /** First write wins; returns the stored row either way. */
  async insertMetadata(id: string, creator: string, meta: LinkMeta, now: number): Promise<MetadataRow> {
    await this.db`INSERT INTO metadata (chain_id, contract, request_id, creator, title, description, visible, created_at, updated_at)
      VALUES (${this.chainId}, ${this.contract}, ${id.toLowerCase()}, ${creator.toLowerCase()}, ${meta.title}, ${meta.description}, ${1}, ${now}, ${now})
      ON CONFLICT (chain_id, contract, request_id) DO NOTHING`
    return (await this.getMetadata(id)) as MetadataRow
  }

  async setVisibility(id: string, visible: boolean, now: number): Promise<void> {
    await this.db`UPDATE metadata SET visible = ${visible ? 1 : 0}, updated_at = ${now}
      WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND request_id = ${id.toLowerCase()}`
  }

  /** Visible metadata for every request a merchant created. */
  async visibleMetadataByCreator(creator: string): Promise<Map<string, LinkMeta & { createdAt: number }>> {
    const rows: Row[] = await this.db`SELECT request_id, title, description, created_at FROM metadata
      WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND creator = ${creator.toLowerCase()} AND visible = ${1}`
    return new Map(rows.map((r) => [str(r.request_id), { title: str(r.title), description: str(r.description), createdAt: num(r.created_at) }]))
  }

  // ---- payments ----
  async insertPayment(p: PaymentRecord): Promise<void> {
    await this.db`INSERT INTO payments (chain_id, contract, key, tx_hash, log_index, block_number, receipt_id, request_id, payer, recipient, token, amount, total_paid, request_completed, timestamp, verified_at, source)
      VALUES (${this.chainId}, ${this.contract}, ${p.key}, ${p.txHash.toLowerCase()}, ${p.logIndex}, ${Number(p.blockNumber)}, ${Number(p.receiptId)}, ${p.requestId.toLowerCase()},
        ${p.payer.toLowerCase()}, ${p.recipient.toLowerCase()}, ${p.token.toLowerCase()}, ${p.amount}, ${p.totalPaid}, ${p.requestCompleted ? 1 : 0}, ${p.timestamp}, ${p.verifiedAt}, ${p.source})
      ON CONFLICT (chain_id, contract, key) DO NOTHING`
  }

  async paymentsByTx(hash: string): Promise<PaymentRecord[]> {
    const rows: Row[] = await this.db`SELECT * FROM payments WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND tx_hash = ${hash.toLowerCase()} ORDER BY log_index`
    return rows.map(toPayment)
  }

  async paymentsByRequest(id: string): Promise<PaymentRecord[]> {
    const rows: Row[] = await this.db`SELECT * FROM payments WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND request_id = ${id.toLowerCase()}
      ORDER BY timestamp DESC, receipt_id DESC LIMIT 500`
    return rows.map(toPayment)
  }

  async paymentsByPayer(payer: string, limit = 500): Promise<PaymentRecord[]> {
    const rows: Row[] = await this.db`SELECT * FROM payments WHERE chain_id = ${this.chainId} AND contract = ${this.contract} AND payer = ${payer.toLowerCase()}
      ORDER BY timestamp DESC, receipt_id DESC LIMIT ${limit}`
    return rows.map(toPayment)
  }

  async paymentsByMerchant(merchant: string, limit = 500): Promise<PaymentRecord[]> {
    const rows: Row[] = await this.db`SELECT p.* FROM payments p
      JOIN requests r ON r.chain_id = p.chain_id AND r.contract = p.contract AND r.id = p.request_id
      WHERE p.chain_id = ${this.chainId} AND p.contract = ${this.contract} AND r.merchant = ${merchant.toLowerCase()}
      ORDER BY p.timestamp DESC, p.receipt_id DESC LIMIT ${limit}`
    return rows.map(toPayment)
  }

  // ---- indexer state ----
  async lastScannedBlock(): Promise<bigint | null> {
    const rows: Row[] = await this.db`SELECT last_block FROM scan_state WHERE chain_id = ${this.chainId} AND contract = ${this.contract}`
    return rows[0] ? BigInt(str(rows[0].last_block)) : null
  }

  async setLastScannedBlock(block: bigint): Promise<void> {
    await this.db`INSERT INTO scan_state (chain_id, contract, last_block) VALUES (${this.chainId}, ${this.contract}, ${Number(block)})
      ON CONFLICT (chain_id, contract) DO UPDATE SET last_block = ${Number(block)}`
  }

  // ---- signature replay protection ----
  /** Returns false if this signature hash was already used. */
  async consumeSignature(hash: string, expiresAt: number, now: number): Promise<boolean> {
    await this.db`DELETE FROM used_signatures WHERE expires_at < ${now}`
    const rows: Row[] = await this.db`INSERT INTO used_signatures (sig_hash, expires_at) VALUES (${hash}, ${expiresAt})
      ON CONFLICT (sig_hash) DO NOTHING RETURNING sig_hash`
    return rows.length === 1
  }
}
