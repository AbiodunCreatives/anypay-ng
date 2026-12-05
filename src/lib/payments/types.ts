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
    source: "coingecko:/simple/price usd-coin";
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
};
