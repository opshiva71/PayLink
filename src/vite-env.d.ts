/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PAYLINK_TESTNET_ADDRESS?: string
  readonly VITE_PAYLINK_TESTNET_DEPLOY_BLOCK?: string
  readonly VITE_PAYLINK_NETWORK?: string
  readonly VITE_API_BASE?: string
  readonly VITE_PAYLINK_MAINNET_ADDRESS?: string
  readonly VITE_PAYLINK_MAINNET_DEPLOY_BLOCK?: string
  readonly VITE_PAYLINK_MAINNET_PAYMENTS_ENABLED?: string
}
