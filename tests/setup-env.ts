// Must be the first import of every backend test file: server/config.ts reads these at import time.
process.env.PAYLINK_STORE_PATH = '/tmp/paylink-test-store.json'
process.env.VITE_PAYLINK_TESTNET_DEPLOY_BLOCK = '0'
process.env.PAYLINK_LOG = 'silent'
process.env.VITE_PAYLINK_TESTNET_ADDRESS = '0x0000000000000000000000000000000000000001'

export {}
