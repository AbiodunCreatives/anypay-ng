import type { PayoutStatus } from "@/lib/payments/types";

export type Bank = { code: string; name: string };

export type ResolveResult =
  | { ok: true; accountName: string }
  | { ok: false; code: "NOT_FOUND" | "UNAVAILABLE" | "INVALID" };

export type OfframpOrderInput = {
  /** Our payment id, so PAJ webhooks can be matched back */
  referenceId: string;
  bankCode: string;
  accountNumber: string;
  /** Solana token mint address the buyer is paying with */
  mint: string;
  /** Naira amount, decimal string */
  fiatAmount: string;
  /** Optional bank statement narration */
  narration?: string;
};

export type OfframpOrder = {
  orderId: string;
  /** Solana address the buyer sends tokens to */
  depositAddress: string;
  /** Exact token amount the buyer must send (as a string to avoid float precision loss) */
  tokenAmount: string;
  /** Naira amount that will be paid out */
  fiatAmount: string;
  accountName: string;
  status: PayoutStatus;
};

export type WebhookEvent = {
  orderId: string;
  referenceId?: string;
  status: PayoutStatus;
};

/**
 * Naira payout provider backed by PAJ Cash v2.
 * Base URL: https://api.paj.cash/pub/v2  —  x-api-key header.
 */
export interface PayoutsProvider {
  readonly mode: "mock" | "paj";
  getBanks(): Promise<Bank[]>;
  resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult>;
  createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder>;
  getOrderStatus(order: { orderId: string; status: PayoutStatus; createdAt?: number }): Promise<PayoutStatus>;
  parseWebhook(rawBody: string, headers: { [k: string]: string | null | undefined }): WebhookEvent;
}
