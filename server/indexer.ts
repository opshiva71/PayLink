import { parseEventLogs, type Address, type PublicClient } from 'viem'
import type { PaymentRecord } from '../src/lib/api'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import type { Config } from './config'
import type { Repo } from './repo'

export interface IndexerStatus {
  running: boolean
  startBlock: string | null
  lastScannedBlock: string | null
  headBlock: string | null
  blocksBehind: string | null
  startedFrom: 'deploy-block' | 'recent-window' | 'resumed' | null
  lastError: string | null
}

/** Blocks re-read on every resume so a shallow reorg can never leave a gap. Inserts are idempotent. */
const REORG_OVERLAP = 20n
const MIN_BATCH = 100n

/**
 * Follows the contract's events and persists requests and payments in the database.
 * Cold start never scans from block 0: it resumes from the stored block, else the deployment block,
 * else a bounded recent window.
 */
export class Indexer {
  readonly status: IndexerStatus = { running: false, startBlock: null, lastScannedBlock: null, headBlock: null, blocksBehind: null, startedFrom: null, lastError: null }
  private timer: ReturnType<typeof setTimeout> | undefined
  private inFlight: Promise<void> | undefined

  constructor(
    private readonly client: PublicClient,
    private readonly repo: Repo,
    private readonly contract: Address,
    private readonly config: Pick<Config, 'deployBlock' | 'fallbackLookback' | 'logBatch' | 'pollIntervalMs'>,
  ) {}

  private async resolveStart(): Promise<{ block: bigint; from: NonNullable<IndexerStatus['startedFrom']> }> {
    const last = await this.repo.lastScannedBlock()
    if (last !== null) {
      const from = last + 1n - REORG_OVERLAP
      return { block: from > 0n ? from : 0n, from: 'resumed' }
    }
    if (this.config.deployBlock !== undefined) return { block: this.config.deployBlock, from: 'deploy-block' }
    const head = await this.client.getBlockNumber({ cacheTime: 0 })
    return { block: head > this.config.fallbackLookback ? head - this.config.fallbackLookback : 0n, from: 'recent-window' }
  }

  private async scanRange(from: bigint, to: bigint): Promise<void> {
    const logs = await this.client.getLogs({ address: this.contract, fromBlock: from, toBlock: to })
    for (const ev of parseEventLogs({ abi: payLinkAbi, eventName: 'PaymentRequestCreated', logs })) {
      await this.repo.upsertRequest({ id: ev.args.id, merchant: ev.args.merchant, txHash: ev.transactionHash, blockNumber: ev.blockNumber.toString() })
    }
    for (const ev of parseEventLogs({ abi: payLinkAbi, eventName: 'PaymentCompleted', logs })) {
      // The log comes from the contract in a mined block, so it is an onchain fact. `source` records that it was
      // indexed rather than verified from a user-submitted hash.
      const record: PaymentRecord = {
        key: `${ev.transactionHash.toLowerCase()}:${ev.logIndex}`,
        txHash: ev.transactionHash.toLowerCase() as PaymentRecord['txHash'],
        logIndex: ev.logIndex,
        blockNumber: ev.blockNumber.toString(),
        receiptId: ev.args.receiptId.toString(),
        requestId: ev.args.requestId,
        payer: ev.args.payer,
        recipient: ev.args.recipient,
        token: ev.args.token,
        amount: ev.args.amount.toString(),
        totalPaid: ev.args.totalPaid.toString(),
        requestCompleted: ev.args.requestCompleted,
        timestamp: Number(ev.args.timestamp),
        verifiedAt: Date.now(),
        source: 'indexer',
      }
      await this.repo.insertPayment(record)
    }
  }

  /** One catch-up pass up to the current head. Concurrent callers share the same pass. */
  syncOnce(): Promise<void> {
    this.inFlight ??= this.run().finally(() => (this.inFlight = undefined))
    return this.inFlight
  }

  private async run(): Promise<void> {
    const start = await this.resolveStart()
    this.status.startBlock ??= start.block.toString()
    this.status.startedFrom ??= start.from
    const head = await this.client.getBlockNumber({ cacheTime: 0 })
    this.status.headBlock = head.toString()
    let cursor = start.block
    let batch = this.config.logBatch
    while (cursor <= head) {
      const to = cursor + batch - 1n > head ? head : cursor + batch - 1n
      try {
        await this.scanRange(cursor, to)
      } catch (err) {
        if (batch > MIN_BATCH) {
          batch = batch / 2n // provider rejected the range: retry smaller
          continue
        }
        throw err
      }
      await this.repo.setLastScannedBlock(to)
      this.status.lastScannedBlock = to.toString()
      this.status.blocksBehind = (head - to).toString()
      cursor = to + 1n
    }
  }

  start(): void {
    this.status.running = true
    const tick = async () => {
      try {
        await this.syncOnce()
        this.status.lastError = null
      } catch (err) {
        this.status.lastError = err instanceof Error ? err.message.slice(0, 200) : 'indexer error'
      } finally {
        this.timer = setTimeout(() => void tick(), this.config.pollIntervalMs)
      }
    }
    void tick()
  }

  stop(): void {
    this.status.running = false
    if (this.timer) clearTimeout(this.timer)
  }
}
