# PayLink backend: production deployment

The backend is a single Bun service (`server/`). It does three things the contract cannot:

1. **Stores link titles and descriptions** so they are visible on every device. Text is accepted only if it hashes to the value the creator recorded onchain.
2. **Verifies payments server-side** and stores receipts. It never trusts a browser's claim of success.
3. **Indexes the contract's events** into a database so history survives any restart and can be rebuilt from the chain.

The app does not depend on it for money movement or for listing links: those come from the contract.

## What is verified for every payment

`POST /payments/verify` re-reads the chain and returns a receipt only if all of these hold:

- the RPC is on the configured chain ID;
- the transaction receipt exists and its status is success;
- the receipt contains `PaymentCompleted` events emitted by the configured PayLink contract address;
- the contract's own receipt record (`getPayment`) agrees with the event on request, payer, recipient, token and amount;
- the request recorded onchain agrees with the event on recipient and token;
- every field the caller said it expected (request, payer, recipient, token, amount) matches.

## Environment variables

Set these on the server. Never put secrets in a `VITE_` variable: those are compiled into the public frontend.

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV=production` | yes | Enables strict startup checks |
| `DATABASE_URL` | yes (production) | `postgres://user:pass@host:5432/db`. Without it the server uses a local SQLite file, fine for development only |
| `VITE_PAYLINK_TESTNET_ADDRESS` | yes | PayLink contract on Arc Testnet (public value) |
| `VITE_PAYLINK_TESTNET_DEPLOY_BLOCK` | yes | Its deployment block. The indexer starts here, never at block 0 |
| `PAYLINK_NETWORK` | no | `arc-mainnet` to serve Arc Mainnet (default `arc-testnet`) |
| `VITE_PAYLINK_MAINNET_ADDRESS`, `VITE_PAYLINK_MAINNET_DEPLOY_BLOCK` | mainnet only | Your reviewed mainnet deployment |
| `CORS_ORIGINS` | yes, unless `SERVE_STATIC=true` | Comma-separated frontend origins, e.g. `https://my-app.vercel.app`. Exact match; `*` is rejected |
| `SERVE_STATIC` | no | `true` serves the built frontend from the same origin (the Docker image does this) |
| `PORT` | no | Listen port (default 3001; most hosts set it for you) |
| `TRUST_PROXY` | no | `true` when behind a proxy you control, so rate limits use `X-Forwarded-For` (the Docker image sets it) |
| `PAYLINK_RPC_URL` | no | Override the public Arc RPC |
| `RATE_LIMIT_READ`, `RATE_LIMIT_WRITE`, `RATE_LIMIT_VERIFY` | no | Requests per minute per IP (defaults 120, 20, 30) |
| `RUN_INDEXER` | no | `false` on extra replicas so only one instance indexes |
| `SQLITE_PATH` | no | SQLite file location when `DATABASE_URL` is unset |

The server holds **no private keys**. It only reads the chain.

## Option A: one container (recommended)

The `Dockerfile` builds the frontend and runs the API and the app from one origin, so no CORS and no `VITE_API_BASE` are needed.

```bash
docker build -t paylink \
  --build-arg VITE_PAYLINK_TESTNET_ADDRESS=0xYourContract \
  --build-arg VITE_PAYLINK_TESTNET_DEPLOY_BLOCK=12345678 .

docker run -p 3001:3001 \
  -e DATABASE_URL=postgres://user:pass@host:5432/paylink \
  -e VITE_PAYLINK_TESTNET_ADDRESS=0xYourContract \
  -e VITE_PAYLINK_TESTNET_DEPLOY_BLOCK=12345678 \
  paylink
```

Any container host works (Fly.io, Railway, Render, a VPS). Use a managed Postgres (Neon, Supabase, the host's own) and put `DATABASE_URL` in the host's secret store. Use the container's `/ready` path as the health check.

## Option B: backend elsewhere, frontend on Vercel or Netlify

1. Deploy the container as above, but set `SERVE_STATIC=false` and `CORS_ORIGINS=https://your-frontend-origin`.
2. Confirm it answers: `curl https://YOUR-BACKEND/ready` returns `{"ready":true}`.
3. Set `VITE_API_BASE=https://YOUR-BACKEND` in the frontend's build environment and redeploy the frontend.

`VITE_API_BASE` is deliberately **not set** in this repository, because no public backend has been deployed from here. Setting it to an address that is not serving PayLink makes the app show a "no backend configured" message.

## Data and persistence

- Titles and descriptions live in the `metadata` table, keyed by chain, contract and onchain request ID, with the creator's address from the chain.
- Payments and requests can be rebuilt from chain events at any time (the indexer does this on an empty database). **Titles cannot**: they exist only in the database. Back up Postgres.
- Run one instance (the rate limiter is in memory and the indexer is single-writer). For more replicas, set `RUN_INDEXER=false` on all but one and use a shared rate limiter in front.
- SQLite on a free host with an ephemeral disk loses titles on every restart. Use Postgres.

## API

All JSON. Errors look like `{ "error": "...", "code": "..." }`. Over the rate limit: `429` with `Retry-After`.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Status, network, contract, indexer progress |
| `GET /ready` | `200` only when the database and the RPC both respond |
| `GET /requests/:id` | Onchain request state, public details, payments |
| `GET /requests/:id/metadata` | Public title and description (`404` if hidden or unknown) |
| `POST /requests/:id/metadata` | Publish title and description. Accepted only if it hashes to the onchain `metadataHash` |
| `PATCH /requests/:id/metadata` | Hide or show details. Needs the creator's wallet signature (`{ visible, auth: { issuedAt, signature } }`); signatures expire after 5 minutes and cannot be replayed |
| `GET /merchants/:address/requests` | A wallet's links with their public titles |
| `GET /merchants/:address/payments` | Payments to a wallet's links |
| `GET /payers/:address/payments` | Payments made by a wallet |
| `GET /payments/tx/:hash` | Verified payment records for a transaction |
| `GET /receipts/:hash` | Receipt with the public link title (`404 not_verified` until verified) |
| `POST /payments/verify` | `{ txHash, expect? }`: verifies against the chain and stores the receipt |

## Security notes

- Writes are validated against the chain, size-limited (4 KB), and must be `application/json`.
- CORS is an exact allowlist; unlisted origins get no CORS headers.
- API responses send `nosniff`, `no-store` and a strict content security policy.
- Unexpected errors return a generic message and a reference ID; details go only to the server log.
- Smart-contract wallets: signatures are checked with ERC-1271 support, so contract wallets can manage their links too.
- Mainnet: the server only reads the chain. Real payments are gated in the frontend by `VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED`, which stays off until you set it.

## Moving existing data

On first start with an empty database, the server imports the earlier JSON-file store (`server/data/store-<chainId>.json`) and renames it to `.imported`.
