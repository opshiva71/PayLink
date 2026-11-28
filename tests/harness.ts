import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPublicClient, createWalletClient, http, type Abi, type Address, type Hex, type PublicClient } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { arcTestnet } from 'viem/chains'
import { payLinkAbi } from '../src/contracts/payLinkAbi'

/** Foundry's public default test mnemonic. Local anvil only; it never touches a real network. */
const ANVIL_MNEMONIC = 'test test test test test test test test test test test junk'
const root = resolve(import.meta.dir, '..')

interface Artifact {
  abi: Abi
  bytecode: { object: Hex }
}

function artifact(file: string, name: string): Artifact {
  const path = resolve(root, `contracts/out/${file}/${name}.json`)
  if (!existsSync(path)) throw new Error(`Missing ${path}. Run "bun run contracts:build" first.`)
  return JSON.parse(readFileSync(path, 'utf8')) as Artifact
}

export async function startChain(port: number) {
  const proc: ChildProcess = spawn('anvil', ['--port', String(port), '--chain-id', String(arcTestnet.id), '--silent'], { stdio: 'ignore' })
  const rpc = `http://127.0.0.1:${port}`
  const chain = { ...arcTestnet, rpcUrls: { default: { http: [rpc] } } }
  const client: PublicClient = createPublicClient({ chain, transport: http(rpc) })
  for (let i = 0; i < 50; i++) {
    try {
      await client.getChainId()
      break
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }

  const wallet = (index: number) =>
    createWalletClient({ account: mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: index }), chain, transport: http(rpc) })

  const raw = async (method: string, params: unknown[]) => {
    const res = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
    return res.json()
  }

  async function deploy(file: string, name: string, args: unknown[], from = wallet(0)): Promise<Address> {
    const a = artifact(file, name)
    const hash = await from.deployContract({ abi: a.abi, bytecode: a.bytecode.object, args })
    const receipt = await client.waitForTransactionReceipt({ hash })
    if (!receipt.contractAddress) throw new Error(`Deploy of ${name} failed`)
    return receipt.contractAddress
  }

  const mock = artifact('PayLinkMocks.sol', 'MockToken')

  return {
    rpc,
    client,
    wallet,
    raw,
    mockAbi: mock.abi,
    deployToken: (name: string, symbol: string, decimals: number) => deploy('PayLinkMocks.sol', 'MockToken', [name, symbol, decimals]),
    deployPayLink: (admin: Address, tokens: Address[]) => deploy('PayLinkPayment.sol', 'PayLinkPayment', [admin, tokens]),
    async increaseTime(seconds: number) {
      await raw('evm_increaseTime', [seconds])
      await raw('evm_mine', [])
    },
    stop: () => {
      proc.kill('SIGKILL')
    },
    abi: payLinkAbi,
  }
}

export type Chain = Awaited<ReturnType<typeof startChain>>
