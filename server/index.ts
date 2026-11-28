import { makeClient } from './chain'
import { loadConfig } from './config'
import { migrate, openDb } from './db'
import { Indexer } from './indexer'
import { importLegacyJson } from './legacy-import'
import { Repo } from './repo'
import { createApp } from './app'
import { log } from './security'

export { createApp }

async function main() {
  const config = loadConfig()
  if (!config.contract) {
    console.error('No PayLink contract address is configured for this network (VITE_PAYLINK_TESTNET_ADDRESS or VITE_PAYLINK_MAINNET_ADDRESS). Deploy first.')
    process.exit(1)
  }
  if (config.production && !config.isPostgres) {
    log('warn', 'sqlite_in_production', { hint: 'Set DATABASE_URL to Postgres, or mount a persistent volume for SQLITE_PATH and run a single instance.' })
  }

  const db = openDb(config)
  await migrate(db, config.isPostgres)
  const repo = new Repo(db, config.chainId, config.contract)
  await importLegacyJson(repo, config.legacyJsonPath)

  const client = makeClient(config)
  const indexer = new Indexer(client, repo, config.contract, config)
  if (config.runIndexer) indexer.start()

  const handle = createApp({ config, client, repo, contract: config.contract, indexer })
  const server = Bun.serve({ port: config.port, fetch: (req, srv) => handle(req, srv.requestIP(req)?.address) })

  const shutdown = () => {
    indexer.stop()
    server.stop()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  log('info', 'listening', { port: config.port, network: config.network, chainId: config.chainId, contract: config.contract, database: config.isPostgres ? 'postgres' : 'sqlite', serveStatic: config.serveStatic, cors: config.corsOrigins })
}

if (import.meta.main) {
  main().catch((err) => {
    console.error('PayLink backend failed to start:', err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
