import type { PaymentStatus } from "./stateMachine";

export type Payment = {
  id: string;                   // nanoid(22)
  fiatCurrency: string;         // lowercase, e.g. "ngn"
  fiatAmount: string;           // decimal string
  /** PAJ offramp rate used to show the estimate (NGN per 1 USD). Set when the first order is created. */
  rate?: {
    fiatPerUsdc: string;        // NGN per 1 USD at time of first order creation
    source: "paj:/pub/v2/rate" | "demo:fixed-rate";
    fetchedAt: number;          // unix ms
  };
  status: PaymentStatus;
  createdAt: number;            // unix ms
  expiresAt: number;            // unix ms
  idempotencyKey: string;
  /** Set when a signed-in merchant creates the link */
  merchantId?: string;
  note?: string;
  /** Hosted demo only */
  demoMerchantName?: string;
  bankName?: string;
  accountLast4?: string;
  /** unix ms when the payment was confirmed */
  paidAt?: number;
  /** Active PAJ offramp order */
  pajOrder?: PajOrderRecord;
};

export type PayoutStatus = "INIT" | "PROCESSING" | "COMPLETED" | "ERROR";

/** A PAJ offramp order attached to this payment */
export type PajOrderRecord = {
  orderId: string;
  /** Solana address the buyer sends tokens to */
  depositAddress: string;
  /** Token mint address (Solana) the buyer is paying with */
  mint: string;
  /** Exact token amount (atomic, as string) the buyer must send */
  tokenAmount: string;
  /** Token decimals */
  decimals: number;
  /** Token symbol for display */
  symbol: string;
  /** Token logo URL */
  logoUrl?: string;
  /** Naira amount this order is for */
  fiatAmount: string;
  status: PayoutStatus;
  bankName: string;
  accountLast4: string;
  accountName: string;
  createdAt: number;
  updatedAt: number;
};

/** What the browser may see (no bank account number, no internal ids beyond payment id) */
export type PublicPayment = {
  id: string;
  merchantName: string;
  fiatCurrency: string;
  fiatAmount: string;
  status: PaymentStatus;
  expiresAt: number;
  note?: string;
  paidAt?: number;
  /** true when this merchant settles to a naira bank account */
  settlesToBank?: boolean;
  /** true while naira payouts are simulated (mock mode) */
  payoutsDemo?: boolean;
  /** Rate snapshot for display — NGN per 1 USD */
  rate?: { fiatPerUsdc: string; source: string };
  /** Active order details for the checkout QR */
  order?: PublicOrder;
};

export type PublicOrder = {
  depositAddress: string;
  mint: string;
  tokenAmount: string;
  decimals: number;
  symbol: string;
  logoUrl?: string;
  status: PayoutStatus;
  bankName: string;
  accountLast4: string;
};
