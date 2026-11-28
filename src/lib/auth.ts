/**
 * Message a link creator signs (EIP-191 personal_sign) to manage their link's public text.
 * Shared by the frontend (signing) and the backend (verification) so both build byte-identical text.
 * The message names the action, request, chain and contract, and carries a timestamp, so a signature
 * cannot be replayed for another request, network, action or time.
 */
export type ManageAction = 'publish' | 'unpublish'

export interface ManageMessageInput {
  action: ManageAction
  requestId: string
  chainId: number
  contract: string
  /** Unix seconds */
  issuedAt: number
}

export function manageMessage(p: ManageMessageInput): string {
  return [
    'PayLink metadata management',
    `Action: ${p.action}`,
    `Request: ${p.requestId.toLowerCase()}`,
    `Chain: ${p.chainId}`,
    `Contract: ${p.contract.toLowerCase()}`,
    `Issued: ${p.issuedAt}`,
  ].join('\n')
}

/** Signatures older (or newer) than this many seconds are rejected. */
export const AUTH_WINDOW_SECONDS = 300
