import type { PayoutStatus } from "@/lib/payments/types";

export type Bank = { code: string; name: string; logo?: string };

export type ResolveResult =
  | { ok: true; accountName: string }
  | { ok: false; code: "NOT_FOUND" | "UNAVAILABLE" | "INVALID" };

/** Result of registering a bank account with PAJ. Includes the permanent deposit address. */
export type RegisterResult =
  | { ok: true; accountName: string; depositAddress: string }
  | { ok: false; code: "NOT_FOUND" | "UNAVAILABLE" | "INVALID" };

export type OfframpOrderInput = {
  referenceId: string;
  bankCode: string;
  accountNumber: string;
  /** naira, decimal string */
  fiatAmount: string;
};

export type OfframpOrder = {
  orderId: string;
  /** Solana address to send USDC to for this order. */
  depositAddress: string;
  accountName: string;
  status: PayoutStatus;
};

export type WebhookEvent = {
  orderId: string;
  status: PayoutStatus;
  referenceId?: string;
};

/**
 * Naira payout provider — PAJ Cash v2 (https://api.paj.cash/pub/v2).
 *
 * PAJ model: register bank account once → get permanent deposit address.
 * USDC sent to that address → naira automatically paid to bank.
 * No per-payment order needed for the simple case.
 */
export interface PayoutsProvider {
  readonly mode: "mock" | "paj";
  getBanks(): Promise<Bank[]>;
  /** Resolve account name. In PAJ mode this also registers the account and returns a deposit address. */
  resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult>;
  /** Register a bank account and get the permanent PAJ deposit address. PAJ mode only. */
  registerBankAccount?(input: { bankCode: string; accountNumber: string }): Promise<RegisterResult>;
  /** Create an explicit fixed-amount offramp order. */
  createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder>;
  getOrderStatus(order: { orderId: string; status: PayoutStatus; createdAt: number }, now: number): Promise<PayoutStatus>;
  /** timestamp is the X-PAJ-Timestamp header value (unix seconds as string). */
  parseWebhook(rawBody: string, signature: string | null, timestamp?: string | null): WebhookEvent;
}
