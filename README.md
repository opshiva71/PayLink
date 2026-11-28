# PayLink

PayLink lets freelancers, creators and businesses create payment links and QR codes, and get paid in USDC or EURC on Arc. Funds go directly from the payer to the recipient, and a payment is only shown as successful after it has been verified onchain.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Payment links with fixed or flexible amounts, expiry, minimum and maximum limits, and optional total caps
- Partial payments (installments) and single-payment links
- Approved assets only (USDC and EURC today), managed by an allowlist in the contract
- QR codes and shareable payment pages
- Links, payments, history and analytics are read directly from the contract, so they load even when the optional backend is offline
- Verified receipts, transaction history with CSV export, and merchant analytics
- Payment recovery: submitted transactions are re-checked after a page refresh
- Direct settlement: PayLink never holds customer funds

Status: running on Arc Testnet. It has had automated tests and an automated review, but no independent professional audit. The app can run on Arc Mainnet, but no mainnet contract is deployed and real payments are disabled by default (see [docs/MAINNET.md](docs/MAINNET.md)).

## Tech stack

- React, Vite, TypeScript, Tailwind CSS, wagmi, viem, ConnectKit
- Solidity (Foundry, OpenZeppelin) for the `PayLinkPayment` contract
- Bun backend (API, receipt verification, event indexer)

## Development

Prerequisites: [Bun](https://bun.sh), [Foundry](https://book.getfoundry.sh) (`forge`, `anvil`).

```bash
bun install
bun run contracts:build      # compile contracts
bun run abi:export           # regenerate src/contracts/payLinkAbi.ts from the build
bun run server               # backend on :3001 (the Vite dev server proxies /api to it)
bun run dev                  # frontend
```

### Environment variables

- `VITE_PAYLINK_TESTNET_ADDRESS`: deployed PayLink contract on Arc Testnet (public address)
- `VITE_PAYLINK_TESTNET_DEPLOY_BLOCK`: block of that deployment, where the indexer starts scanning
- `VITE_PAYLINK_NETWORK` and `PAYLINK_NETWORK`: set to `arc-mainnet` to use Arc Mainnet (default: Arc Testnet)
- `VITE_PAYLINK_MAINNET_ADDRESS`, `VITE_PAYLINK_MAINNET_DEPLOY_BLOCK`: your own mainnet deployment (empty until deployed)
- `VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED`: `true` enables real payments on mainnet (off by default)
- `PAYLINK_ADMIN`, `PAYLINK_TOKENS`: used only by the mainnet deploy script and preflight checker (see `config/mainnet.env.template`)

Mainnet tooling (reads `config/mainnet.env`; testnet `.env` is never touched): `bun run dev:mainnet`, `bun run build:mainnet`, `bun run server:mainnet`, `bun run preflight:mainnet` (read-only checks), `bun run deploy:mainnet:dry` (simulation, sends nothing), `contracts/script/DeployPayLinkMainnet.s.sol`.
- `DATABASE_URL`: Postgres connection string for the backend (production). Without it the backend uses a local SQLite file
- `CORS_ORIGINS`: frontend origin(s) allowed to call a separately hosted backend
- `SERVE_STATIC`, `TRUST_PROXY`, `RATE_LIMIT_READ`, `RATE_LIMIT_WRITE`, `RATE_LIMIT_VERIFY`, `RUN_INDEXER`, `SQLITE_PATH`, `PORT`: optional backend settings (see docs/BACKEND.md)
- `VITE_API_BASE`: URL of a separately hosted backend, for static frontend deployments (unset by default)
- `PAYLINK_RPC_URL`: optional RPC override for the backend and scripts
- `PAYLINK_SERVER_PORT`: optional backend port (default 3001)
- `PAYLINK_STORE_PATH`: optional location of the backend's data file
- `E2E_WALLET_FILE`: only for `bun run test:e2e`, path to a JSON file of throwaway test keys
- `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS`: provisioned by Arc Studio, optional elsewhere

### Tests

```bash
bun run contracts:test       # Foundry unit, fuzz and invariant tests (invariants take a few minutes)
bun run test:app             # builds, then runs backend/verification/logic tests against a local anvil chain
bun run test:e2e             # live Arc Testnet payment run with a throwaway funded wallet (needs E2E_WALLET_FILE)
bun run verify:deployment    # checks the deployed contract's network, bytecode and approved tokens
bun run check                # lint and typecheck
```

### Deploying your own instance

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
