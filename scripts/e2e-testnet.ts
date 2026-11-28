/**
 * Live Arc Testnet end-to-end test for the deployed PayLink contract and the running backend.
 * Uses TEST funds only. Requires:
 *   - E2E_WALLET_FILE: path to a JSON file { "payerKey": "0x..", "recipientKey": "0x.." } (throwaway test keys; never printed)
 *   - the backend running on :3001 (bun run server)
 *   - the payer funded with Arc Testnet USDC (it also pays gas)
 * Usage: E2E_WALLET_FILE=/tmp/e2e-wallet.json bun run test:e2e
 */
import { readFileSync } from 'node:fs'
import { createPublicClient, createWalletClient, erc20Abi, http, isAddress, parseEventLogs, parseUnits, type Hash, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arcTestnet } from 'viem/chains'
import { payLinkAbi } from '../src/contracts/payLinkAbi'
import { metadataHash } from '../src/lib/metadata'
import { getChain, getUsdc } from '../src/onchain-facts'

const walletFile = process.env.E2E_WALLET_FILE
const contract = process.env.VITE_PAYLINK_TESTNET_ADDRESS
const api = process.env.E2E_API ?? 'http://localhost:3001'
if (!walletFile || !contract || !isAddress(contract)) throw new Error('Set E2E_WALLET_FILE and VITE_PAYLINK_TESTNET_ADDRESS')

const keys = JSON.parse(readFileSync(walletFile, 'utf8')) as { payerKey: Hex; recipientKey: Hex }
const payer = privateKeyToAccount(keys.payerKey)
const recipient = privateKeyToAccount(keys.recipientKey)
const rpc = getChain(arcTestnet.id)!.rpcUrls[0]
const client = createPublicClient({ chain: arcTestnet, transport: http(rpc) })
const wallet = createWalletClient({ account: payer, chain: arcTestnet, transport: http(rpc) })
const usdc = getUsdc(arcTestnet.id)
if (!usdc) throw new Error('USDC fact missing')
const token = usdc.address as `0x${string}`

let failures = 0
const step = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
  if (!ok) failures++
}

async function tx(hash: Promise<Hash>) {
  const h = await hash
  const receipt = await client.waitForTransactionReceipt({ hash: h, timeout: 90_000 })
  return { hash: h, receipt }
}

const balanceOf = (a: `0x${string}`) => client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [a] })
const post = async (path: string, body: unknown) => {
  const res = await fetch(`${api}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}
const get = async (path: string) => {
  const res = await fetch(`${api}${path}`)
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

step('network is Arc Testnet', (await client.getChainId()) === arcTestnet.id)
const startBalance = await balanceOf(payer.address)
step('payer funded', startBalance > parseUnits('1', usdc.decimals), `${startBalance} base units`)

// 1. create a fixed 0.50 USDC request that allows installments, paid to the second wallet
const meta = { title: 'E2E test invoice', description: 'Live Arc Testnet end-to-end run' }
const total = parseUnits('0.5', usdc.decimals)
const created = await tx(
  wallet.writeContract({
    address: contract,
    abi: payLinkAbi,
    functionName: 'createRequest',
    args: [{ recipient: recipient.address, token, amount: total, minPayment: 0n, maxPayment: 0n, totalCap: 0n, expiresAt: 0n, allowPartial: true, singlePayment: false, metadataHash: metadataHash(meta) }],
  }),
)
step('createRequest mined', created.receipt.status === 'success', created.hash)
const [ev] = parseEventLogs({ abi: payLinkAbi, eventName: 'PaymentRequestCreated', logs: created.receipt.logs.filter((l) => l.address.toLowerCase() === contract.toLowerCase()) })
const id = ev.args.id
step('request id emitted', Boolean(id), id)

// 2. metadata accepted only with the matching hash
const forged = await post(`/requests/${id}/metadata`, { title: 'Forged', description: 'x' })
step('forged metadata rejected', forged.status === 422)
const saved = await post(`/requests/${id}/metadata`, meta)
step('real metadata accepted', saved.status === 200)

// 3. recipient is the second wallet; pay in two installments
const before = await balanceOf(recipient.address)
const parts = [parseUnits('0.2', usdc.decimals), parseUnits('0.3', usdc.decimals)]
const hashes: Hash[] = []
for (const [i, amount] of parts.entries()) {
  await tx(wallet.writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [contract, amount] }))
  const paid = await tx(wallet.writeContract({ address: contract, abi: payLinkAbi, functionName: 'pay', args: [id, amount] }))
  step(`installment ${i + 1} mined`, paid.receipt.status === 'success', paid.hash)
  hashes.push(paid.hash)
  const verified = await post('/payments/verify', { txHash: paid.hash })
  step(`installment ${i + 1} verified by backend`, verified.status === 200 && verified.json.verified === true)
}

// 4. exact settlement and zero custody
const after = await balanceOf(recipient.address)
step('recipient received exactly the total', after - before === total, `${after - before}`)
const held = await balanceOf(contract)
step('contract holds zero USDC', held === 0n, `${held}`)

// 5. onchain and backend views agree
const view = await get(`/requests/${id}`)
step('request is completed', view.json.status === 2)
step('backend lists both verified payments', Array.isArray(view.json.payments) && view.json.payments.length === 2)
const onchain = await client.readContract({ address: contract, abi: payLinkAbi, functionName: 'getRequest', args: [id] })
step('onchain totalPaid equals total', onchain.totalPaid === total && onchain.completed)

// 6. a completed link refuses another payment
let refused = false
try {
  await client.simulateContract({ address: contract, abi: payLinkAbi, functionName: 'pay', args: [id, parts[0]], account: payer.address })
} catch {
  refused = true
}
step('completed link refuses further payment', refused)

// 7. a non-payment transaction is never verified
const notPayment = await tx(wallet.writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [contract, 0n] }))
const rejected = await post('/payments/verify', { txHash: notPayment.hash })
step('non-payment tx rejected', rejected.status === 422 && rejected.json.verified === false)

console.log(JSON.stringify({ requestId: id, createTx: created.hash, paymentTxs: hashes }, null, 2))
process.exit(failures ? 1 : 0)
