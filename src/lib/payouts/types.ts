import type { PayoutStatus } from "@/lib/payments/types";

export type Bank = { code: string; name: string; logo?: string };

export type ResolveResult =
  | { ok: true; accountName: string }
  | { ok: false; code: "NOT_FOUND" | "UNAVAILABLE" | "INVALID" };

/** Result of registering a bank account with PAJ (POST /bank-account). */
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
  /** Solana address PAJ lent to this order: send the USDC here (to its USDC token account). */
  depositAddress: string;
  /** Name the bank returned for the payout account, when PAJ includes it. */
  accountName?: string;
  /** Tokens PAJ expects for fiatAmount, in UI units (e.g. 6.84 USDC), when PAJ includes it. */
  tokenAmount?: number;
  status: PayoutStatus;
};

export type WebhookEvent = {
  orderId: string;
  status: PayoutStatus;
  referenceId?: string;
};

/**
 * Naira payout provider: PAJ Cash v2 (https://docs.paj.cash).
 *
 * Rempa uses fixed-amount offramp orders (POST /offramp): one order per payment, opened before the buyer signs,
 * and the buyer's USDC goes straight to the order's `address`. PAJ pays the naira when the deposit lands.
 * Order addresses come from a shared pool and are only lent for ~2 hours without a deposit, so an order is used
 * only for its own payment (payment links live 30 minutes).
 */
export interface PayoutsProvider {
  readonly mode: "paj";
  getBanks(): Promise<Bank[]>;
  /** Confirm the account with the bank (via PAJ registration) and return the account name. */
  resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult>;
  /** Register a bank account; returns the bank's account name and PAJ's permanent address for it. */
  registerBankAccount(input: { bankCode: string; accountNumber: string }): Promise<RegisterResult>;
  /** Open a fixed-amount offramp order. NOT idempotent at PAJ: callers must guard against opening it twice. */
  createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder>;
  /** Current order status from PAJ (GET /transaction/{id}). Throws on transport errors. */
  getOrderStatus(orderId: string): Promise<PayoutStatus>;
  /** timestamp is the X-PAJ-Timestamp header value (unix seconds as string). */
  parseWebhook(rawBody: string, signature: string | null, timestamp?: string | null): WebhookEvent;
}
