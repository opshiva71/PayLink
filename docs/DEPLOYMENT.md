# Deployment guide (Arc Testnet)

This guide covers deploying PayLink to **Arc Testnet**. Mainnet preparation notes are in [MAINNET.md](MAINNET.md); any mainnet deployment must be reviewed and operated by you outside Arc Studio.

## Current testnet deployment

- Network: Arc Testnet, chain ID 5042002
- Contract: `0x35d82a2bac807dcd07f8195747b49fec793cbd1d`
- Approved assets at deploy: USDC (`0x3600000000000000000000000000000000000000`) and EURC (`0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a`), both 6 decimals
- Admin: the shared Arc Studio platform deployer wallet. You cannot sign as it, so you cannot add assets or pause this instance. Deploy your own instance (below) if you need admin control.

The PayLink contract address is always separate from token addresses. Never reuse a token address as the PayLink address.

## Verify a deployment

```bash
bun run contracts:build
bun run verify:deployment            # uses VITE_PAYLINK_TESTNET_ADDRESS
bun run verify:deployment 0xAddress  # or pass an address
```

It checks the RPC chain ID, that the on-chain bytecode equals your local build, and that every approved token's decimals match the token itself.

## Deploy your own instance

1. Import a deployer key into a Foundry keystore (never pass a raw key on the command line):
   `cast wallet import paylink-deployer --interactive`
2. Fund that address with Arc Testnet USDC for gas (faucet.circle.com, or Get test USDC in Arc Studio).
3. Set the admin and approved tokens:
   ```bash
   export PAYLINK_ADMIN=0xYourAdminAddress
   export PAYLINK_TOKENS=0x3600000000000000000000000000000000000000,0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a
   ```
4. Deploy:
   ```bash
   forge script contracts/script/DeployPayLink.s.sol \
     --rpc-url https://rpc.testnet.arc.io --account paylink-deployer --broadcast
   ```
5. Put the printed address in `.env` as `VITE_PAYLINK_TESTNET_ADDRESS` and the deployment block as `VITE_PAYLINK_TESTNET_DEPLOY_BLOCK`.
6. Run `bun run abi:export` if the contract changed, then `bun run verify:deployment`.
7. Restart the backend (`bun run server`) and the dev server so they pick up the new values.

## Operating notes

- The backend keeps verified payments in `server/data/store.json`. If it is deleted, the indexer rebuilds payments and links from chain events starting at the deploy block.
- The contract holds no funds and has no withdraw function. The pauser can pause new links and payments; it cannot move money.
- Roles: `DEFAULT_ADMIN_ROLE` (grants roles), `TOKEN_MANAGER_ROLE` (add or disable assets), `PAUSER_ROLE` (pause and resume).

## Before any real-funds use

- Obtain an independent professional audit. The automated reviews and tests here are not a substitute.
- Review every address, role holder and chain setting yourself.
- Keep real payments disabled until you have completed that review.
