/** Maps PayLink custom errors and wallet errors to plain, actionable messages. Never shows raw RPC text. */
const CONTRACT_ERRORS: Record<string, string> = {
  TokenNotSupported: 'This asset is not approved for PayLink.',
  TokenDisabled: 'This asset is currently disabled.',
  RequestNotActive: 'This payment link is no longer active.',
  RequestNotFound: 'This payment link does not exist on this network.',
  ZeroPayment: 'Enter an amount greater than zero.',
  SelfPayment: 'You cannot pay a link that sends money to your own address.',
  IncorrectPaymentAmount: 'This link requires the exact amount shown.',
  PaymentBelowMinimum: 'The amount is below the minimum for this link.',
  PaymentAboveMaximum: 'The amount is above the maximum for this link.',
  PaymentExceedsRemaining: 'The amount is more than what is still owed on this link.',
  UnexpectedTransferAmount: 'The token did not transfer the exact amount, so the payment was refused.',
  EnforcedPause: 'PayLink is paused by the administrator.',
  NotMerchant: 'Only the link creator can do this.',
  RequestAlreadyCompleted: 'This link is already fully paid.',
  RequestAlreadyCancelled: 'This link was already cancelled.',
  InvalidExpiry: 'The expiry must be in the future.',
  InvalidConfig: 'These options cannot be combined.',
  InvalidPaymentBounds: 'The maximum must be at least the minimum (and at least the full amount for a one-shot link).',
  MinimumExceedsTarget: 'The minimum payment is higher than the amount or cap.',
  AccessControlUnauthorizedAccount: 'Your wallet is not authorized for this action.',
}

export function parseOnchainError(error: unknown): string {
  const e = error as { code?: number; shortMessage?: string; message?: string; name?: string; cause?: unknown } | null
  const text = `${e?.shortMessage ?? ''} ${e?.message ?? ''}`
  const lower = text.toLowerCase()
  if (e?.code === 4001 || lower.includes('user rejected') || lower.includes('user denied')) return 'Transaction cancelled in wallet.'
  for (const [name, message] of Object.entries(CONTRACT_ERRORS)) {
    if (text.includes(name)) return message
  }
  if (lower.includes('insufficient funds') || lower.includes('exceeds balance') || lower.includes('transfer amount exceeds')) {
    return 'Insufficient balance for this payment or for gas.'
  }
  if (lower.includes('allowance')) return 'The token allowance is too low. Approve the amount first.'
  if (lower.includes('reverted')) return 'The transaction was rejected by the contract. Nothing was charged.'
  if (lower.includes('network') || lower.includes('timeout') || lower.includes('fetch')) {
    return 'Network issue. Check your connection and try again.'
  }
  return 'Something went wrong. Please try again.'
}

export const isUserRejection = (error: unknown) => parseOnchainError(error) === 'Transaction cancelled in wallet.'
