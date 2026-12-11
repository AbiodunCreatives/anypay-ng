import type { PaymentStatus } from "./stateMachine";

export type Verdict = "go" | "caution" | "stop";

export type Payment = {
  id: string; // nanoid(22), ~131 bits
  /**
   * Where the buyer's USDC goes: the Solana address of this payment's PAJ offramp order (PAJ pays the merchant
   * naira when it arrives). Empty until the order is opened on the first wallet scan.
   */
  merchantWallet: string;
  fiatCurrency: string; // lowercase, e.g. "ngn"
  fiatAmount: string; // decimal string, max 2 dp
  usdcMint: string;
  usdcTargetAtomic: string; // bigint as string
  rate: {
    fiatPerUsdc: string;
    source: "coingecko:/simple/price usd-coin" | "paj:/offramp";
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
  /** The merchant this payment settles to (always set: payments are created only for a merchant). */
  merchantId?: string;
  /** The merchant's business name when the payment was created (wallet label, checkout, receipt). */
  merchantName?: string;
  note?: string;
  /** unix ms when the payment was verified on-chain */
  paidAt?: number;
  /** Naira payout order (PAJ Cash v2 offramp), opened once per payment before the buyer signs. */
  payout?: PayoutRecord;
};

export type PayoutStatus = "INIT" | "PROCESSING" | "COMPLETED" | "ERROR";

export type PayoutRecord = {
  mode: "paj";
  /** PAJ order id (GET /transaction/{id}). Stored before any USDC can move, so the order is never opened twice. */
  orderId: string;
  /** Solana address PAJ lent to this order; the USDC transfer goes to its USDC token account. */
  depositAddress: string;
  /** USDC (atomic) PAJ quoted for the naira amount, when it returned one. */
  quotedUsdcAtomic?: string;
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
  memo: string; // "rempa:<paymentId>:<attemptId>"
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
  /** Present once the naira payout order exists. */
  payout?: PublicPayout;
};

export type PublicPayout = { status: PayoutStatus; bankName: string; accountLast4: string };
