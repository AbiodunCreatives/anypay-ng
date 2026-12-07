import type { PayoutStatus } from "@/lib/payments/types";

export type Bank = { code: string; name: string };

export type ResolveResult =
  | { ok: true; accountName: string }
  | { ok: false; code: "NOT_FOUND" | "UNAVAILABLE" | "INVALID" };

export type OfframpOrderInput = {
  /** our payment id, so PAJ webhooks can be matched back */
  referenceId: string;
  bankCode: string;
  accountNumber: string;
  /** naira, decimal string */
  fiatAmount: string;
};

export type OfframpOrder = {
  orderId: string;
  /** Where the USDC must be sent for this order (PAJ deposit address). Mock mode returns a placeholder. */
  depositAddress: string;
  accountName: string;
  status: PayoutStatus;
};

export type WebhookEvent = { orderId: string; status: PayoutStatus };

/**
 * Naira payout provider. Mirrors PAJ Cash v2 (https://api.paj.cash/pub/v2, `x-api-key` header):
 *  getBanks         -> GET  /bank
 *  resolveAccount   -> POST /bank-account/resolve (account name check)
 *  createOfframpOrder -> POST /offramp {bankCode, accountNumber, currency:"NGN", fiatAmount, mint, chain:"SOLANA", webhookURL, referenceId}
 *  parseWebhook     -> verifies the signed webhook; INIT -> PROCESSING -> COMPLETED | ERROR
 */
export interface PayoutsProvider {
  readonly mode: "mock" | "paj";
  getBanks(): Promise<Bank[]>;
  resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult>;
  createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder>;
  /** Poll-style status read (mock derives it from time; PAJ relies on webhooks and returns the stored value). */
  getOrderStatus(order: { orderId: string; status: PayoutStatus; createdAt: number }, now: number): Promise<PayoutStatus>;
  parseWebhook(rawBody: string, signature: string | null): WebhookEvent;
}
