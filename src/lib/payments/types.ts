import type { PaymentStatus } from "./stateMachine";

export type Verdict = "go" | "caution" | "stop";

export type Payment = {
  id: string; // nanoid(22), ~131 bits
  merchantWallet: string;
  fiatCurrency: string; // lowercase, e.g. "ngn"
  fiatAmount: string; // decimal string, max 2 dp
  usdcMint: string;
  usdcTargetAtomic: string; // bigint as string
  rate: {
    fiatPerUsdc: string;
    source: "coingecko:/simple/price usd-coin" | "demo:fixed-rate";
    lastUpdatedAt: number; // unix seconds from CoinGecko
    fetchedAt: number; // unix seconds when we fetched it
  };
  status: PaymentStatus;
  createdAt: number; // unix ms
  priceLockedUntil: number; // unix ms
  expiresAt: number; // unix ms
  idempotencyKey: string;
  attempts: string[]; // attempt ids, newest last
  paidAttemptId?: string;
  paidSignature?: string;
  paidSlot?: string;
  /** Set when the payment was created by a signed-in merchant (absent for the single-merchant admin flow). */
  merchantId?: string;
  note?: string;
  /** Hosted demo only: shop name carried in the signed payment token. */
  demoMerchantName?: string;
  /** Hosted demo: merchant payout bank, carried in the signed token. */
  bankName?: string;
  accountLast4?: string;
  /** unix ms when the payment was verified on-chain */
  paidAt?: number;
  /** Naira payout order (PAJ Cash offramp). `mode: "mock"` means simulated: no money moves. */
  payout?: PayoutRecord;
};

export type PayoutStatus = "INIT" | "PROCESSING" | "COMPLETED" | "ERROR";

export type PayoutRecord = {
  mode: "mock" | "paj";
  orderId: string;
  status: PayoutStatus;
  bankName: string;
  accountLast4: string;
  accountName: string;
  createdAt: number;
  updatedAt: number;
};

export type AttemptStatus =
  | "quoting"
  | "liquidity_check"
  | "rejected"
  | "awaiting_signature"
  | "submitted"
  | "confirmed"
  | "failed"
  | "expired"
  | "cancelled";

export type Attempt = {
  id: string;
  paymentId: string;
  wallet: string;
  inputMint: string;
  inputDecimals: number;
  inputSymbol?: string;
  /** USDC target this attempt was built for (the payment target can move when the rate lock refreshes). */
  usdcTargetAtomic?: string;
  path: "swap" | "direct-usdc";
  inAmountAtomic: string;
  quoteOutAtomic: string;
  minOutAtomic: string;
  priceImpactPct: string;
  slippageBps: number;
  cgPriceUsd: string;
  cgReserveUsd: string;
  verdict: Verdict;
  referenceAddress: string; // fresh random pubkey per attempt
  memo: string; // "anypay:<paymentId>:<attemptId>"
  messageSha256: string;
  unsignedTxBase64: string;
  lastValidBlockHeight: string; // bigint as string
  quoteExpiresAt: number; // unix ms
  status: AttemptStatus;
  signature?: string;
  error?: { code: string; detail?: string };
  createdAt: number; // unix ms
  updatedAt: number; // unix ms
};

/** Public view of a payment (safe to send to the browser) */
export type PublicPayment = {
  id: string;
  merchantName: string;
  fiatCurrency: string;
  fiatAmount: string;
  usdcTargetAtomic: string;
  status: PaymentStatus;
  expiresAt: number;
  rate: Payment["rate"];
  paidSignature?: string;
  paidSlot?: string;
  note?: string;
  paidAt?: number;
  /** true when the merchant is paid out in naira to a bank account */
  settlesToBank?: boolean;
  /** true while naira payouts are simulated (PAYOUTS_MODE=mock) */
  payoutsDemo?: boolean;
  /** Present when the merchant is paid out in naira. `demo: true` means the payout is simulated. */
  payout?: PublicPayout;
};

export type PublicPayout = { status: PayoutStatus; demo: boolean; bankName: string; accountLast4: string };
