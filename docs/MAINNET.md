# PayLink on Arc Mainnet (chain 5042)

Status: **prepared, not deployed, payments disabled.** No Mainnet contract exists yet, no address is configured, and
real Mainnet payments are off. Your Arc Testnet deployment and settings are untouched and keep working.

> Transactions on mainnet involve real funds and are irreversible. Arc Studio does not deploy to, sign for, fund or
> transact on mainnet for you. Everything below is done by you, outside Arc Studio. No independent professional
> audit of this contract exists; the project's tests and automated reviews are not a substitute for one.

## What is separate

| | Testnet (working today) | Mainnet (prepared) |
|---|---|---|
| Chain | Arc Testnet, 5042002 | Arc Mainnet, 5042 |
| Contract source | `contracts/PayLinkPayment.sol` | the same file, single source of truth |
| Deploy script | `contracts/script/DeployPayLink.s.sol` | `contracts/script/DeployPayLinkMainnet.s.sol` |
| Config | `.env` (`VITE_PAYLINK_TESTNET_*`) | `config/mainnet.env` (`VITE_PAYLINK_MAINNET_*`), from `config/mainnet.env.template` |
| Contract address | `0x35d82a2bac807dcd07f8195747b49fec793cbd1d` | **empty until you deploy** |
| Real payments | on (test funds) | **off** (`VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED` must be `true` and an address must exist) |

The PayLink contract address is always its own deployment. It is never a token address. The contract, the deploy
script, the app, the backend and the preflight checker all refuse an address equal to USDC or a Circle protocol contract.
Payment tokens (USDC, EURC) are configured separately through `PAYLINK_TOKENS`.

## Verified Arc Mainnet token addresses

Read from Arc's official page https://docs.arc.io/arc/references/contract-addresses on 2026-10-31. Re-open the page and
compare before you deploy; the explorer links there let you check each address yourself.

| Token | Arc Mainnet address | Decimals |
|---|---|---|
| USDC (ERC-20 interface of the native token) | `0x3600000000000000000000000000000000000000` | 6 |
| EURC | `0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1` | 6 |

These are payment assets. The PayLink contract address is a different address that your deployment creates.
Arc's docs list no wrapped USDC and no separate "WUSDC": the USDC above is the one to approve.

## Use Arc Foundry

Arc documents `arc-forge` (a Foundry fork that matches Arc's runtime) for building, testing and deploying:
https://docs.arc.io/arc/tutorials/install-arc-foundry. Download the release for your platform, check the published
`.sha256`, and put `arc-forge` on your PATH. Then:

- `bun run contracts:test:arc` runs the whole Foundry suite against Arc's runtime (`arc-forge test --network arc`).
  It passed (111 tests, invariants excluded for time) with Arc Foundry v0.8.0-2 in this project's sandbox.
- `bun run deploy:mainnet:dry` uses `arc-forge script`, and so should the real deployment.

Arc's fee floor is 20 gwei `maxFeePerGas`; gas is paid in USDC.

## Configure `config/mainnet.env` (no secrets in this file)

1. `cp config/mainnet.env.template config/mainnet.env` (the copy is git-ignored; the template stays empty).
2. Fill only these two values before deploying:
   ```
   PAYLINK_ADMIN=0xYourAdminAddress
   PAYLINK_TOKENS=0x3600000000000000000000000000000000000000,0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1
   ```
   - `PAYLINK_ADMIN` is a public address. Use a multisig. It receives the admin, pauser and token-manager roles, so
     whoever controls it controls the contract's settings. It must not be the shared Arc Studio wallet.
   - Keep `VITE_PAYLINK_MAINNET_ADDRESS` and `VITE_PAYLINK_MAINNET_DEPLOY_BLOCK` empty until you have deployed.
   - Keep `VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED=false`.
3. Never write a private key, seed phrase, keystore password or API secret in this file or in chat. The deploy key
   lives in a Foundry keystore on your machine: `arc-cast wallet import paylink-deployer --interactive` (it asks for the
   key and a password in your terminal only), then deploy with `--account paylink-deployer`. A hardware wallet also works.
   The preflight checker fails if it finds a key-like variable in `config/mainnet.env`.

## Run the preflight checker

`bun run preflight:mainnet` reads `config/mainnet.env` and, for the token checks, Arc Mainnet's public RPC (read-only; it
sends nothing and needs no key). Add `-- --offline` to skip every network call.

1. Build first: `bun run contracts:build`.
2. Run it. Each line is `PASS`, `FAIL` or `INFO`. The run must end with "Preflight passed." and exit code 0.
3. What it checks: no key-like values in the file; payments disabled; Arc Mainnet settings (chain 5042,
   `https://rpc.mainnet.arc.io`, `https://explorer.arc.io`); the RPC answers with chain 5042; the admin is a valid address
   and not the shared wallet; tokens are valid, unique and not the admin; every token is on Arc's documented list (anything
   else fails unless you add `--allow-other-tokens` after verifying it yourself); each token has contract code and valid
   `decimals()` on Mainnet; no PayLink address is configured yet; the build exists.
4. Any `FAIL`: fix the cause and re-run. Do not deploy while it fails.

## Run the dry run and read the result

```
set -a; . config/mainnet.env; set +a
bun run deploy:mainnet:dry
```
No `--broadcast`, no account: Foundry only simulates, and nothing is sent. Read the output like this:

- **Logs** show `Arc Mainnet chain id: 5042`, your admin and each approved token. Check them character by character.
- **`Chain 5042`** under "Setting up 1 EVM". Anything else means the wrong RPC; the script also refuses to run.
- **`PayLinkPayment deployed at: 0x...`** in a dry run is only a simulated address. The real address is created when you
  broadcast and can differ.
- **Estimated gas and amount** are estimates. In a local simulation of this script they were about 2.85 million gas
  at about 40 gwei, roughly 0.11 USDC. Foundry labels the unit "ETH"; on Arc the fee is paid in USDC.
- **`SIMULATION COMPLETE`** and no `Error:` line means every check passed.
- **`Error: script failed: <Name>(...)`** means a safety check stopped it: `WrongChain` (wrong RPC), `ZeroAdmin`,
  `SharedPlatformWalletAsAdmin`, `NoTokens`, `ZeroToken`, `DuplicateToken`, `TokenHasNoCode(addr)` (wrong or mistyped
  token address), `TokenDecimalsInvalid`, `AdminIsToken`. `environment variable "PAYLINK_ADMIN" not found` means the config was
  not loaded (run the `set -a; . config/mainnet.env` line in the same terminal).

## Manual deployment steps (you run these)

1. **Get an independent audit.** Do not skip this for real funds.
2. **Install Arc Foundry and import your deployer key** into a keystore (see above). Fund that wallet with Arc Mainnet
   USDC for gas.
3. **Configure** `config/mainnet.env` (above).
4. **Build and test.** `bun run contracts:build && bun run contracts:test:arc && bun run test:app`
5. **Preflight**, then the **dry run** (above). Both must be clean.
6. **Deploy.** Same command, with your keystore and `--broadcast`:
   ```
   arc-forge script contracts/script/DeployPayLinkMainnet.s.sol \
     --rpc-url https://rpc.mainnet.arc.io --account paylink-deployer --broadcast
   ```
   It prints `PayLinkPayment deployed at: 0x...`. The deployment block is in
   `broadcast/DeployPayLinkMainnet.s.sol/5042/run-latest.json` (`receipts[0].blockNumber`, hex) or on the explorer.
7. **Verify the deployment.** Put the address and block in `config/mainnet.env`, then
   `bun run preflight:mainnet -- --post 0xYourAddress`. It checks the chain, that the on-chain bytecode equals your build,
   tokens and decimals, that your admin holds every role, that the shared Arc Studio wallet holds none, that the contract is
   not paused, and that its address is not a token address.
8. **Point the app and backend at Mainnet (payments still off).** Mainnet values live in `config/mainnet.env`, which Vite
   and the backend do not load by themselves, so use `bun run dev:mainnet` (preview), `bun run build:mainnet` (production
   build) and `bun run server:mainnet` (backend). They select Arc Mainnet and leave your testnet `.env` and the `dev` /
   `server` scripts on Testnet. For a hosted deployment, set the same variables in the host's environment. The app then
   reads your Mainnet contract but blocks creating and paying links with a clear notice.
9. **Test with a trivial amount** only after your own independent review, then set
   `VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED=true` in `config/mainnet.env` and run `bun run build:mainnet` again.

Backend and frontend hosting are in `docs/BACKEND.md`. Use a separate `DATABASE_URL` for Mainnet: records are scoped by
chain and contract, but keeping them apart is simpler to reason about.
