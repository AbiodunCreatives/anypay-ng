import Decimal from "decimal.js";
import { LIQ } from "@/config/liquidity";
import type { Verdict } from "@/lib/payments/types";

export type StopCode =
  | "NO_PRICE"
  | "THIN_LIQUIDITY"
  | "THIN_FOR_AMOUNT"
  | "STALE_TRADES"
  | "BONDING_CURVE"
  | "HONEYPOT"
  | "HIGH_PRICE_IMPACT"
  | "RATE_MISMATCH"
  | "NO_ROUTE"
  | "NOT_ENOUGH_BALANCE"
  | "NEED_SOL_FOR_FEES"
  | "PRICE_MOVING";

export type CautionCode = "LOW_SCORE" | "UNVERIFIED" | "FREEZE_AUTH";

export type EvalCode = StopCode | CautionCode;

export type EvalResult = {
  verdict: Verdict;
  stops: StopCode[];
  cautions: CautionCode[];
};

export type TokenInfo = {
  priceUsd: string | null; // CoinGecko price_usd (string)
  totalReserveUsd: string | null; // CoinGecko total_reserve_in_usd
  lastTradeTimestamp: string | null; // unix seconds as string
  launchpadCompleted: boolean | null; // null = not on a launchpad
  isHoneypot: boolean | "unknown";
  gtScore: number | null;
  gtVerified: boolean | null;
  freezeAuthority: string | null; // "no" or a pubkey
};

export type QuoteInfo = {
  priceImpactPct: string; // decimal ratio from Jupiter, e.g. "0.005" = 0.5%
  inAmountAtomic: bigint;
  inDecimals: number;
  cgPriceUsd: string; // CoinGecko price used for deviation check
  usdcTargetAtomic: bigint;
};

/**
 * Pre-quote evaluation: uses only CoinGecko data (cheap, no Jupiter call).
 * Returns all applicable stop and caution codes.
 */
export function evaluateTokenPreQuote(
  token: TokenInfo,
  paymentUsd: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): EvalResult {
  const stops: StopCode[] = [];
  const cautions: CautionCode[] = [];

  // L0: No price
  if (!token.priceUsd || new Decimal(token.priceUsd).lte(0)) {
    stops.push("NO_PRICE");
    return { verdict: "stop", stops, cautions };
  }

  // L1: Absolute reserve floor
  const reserve = token.totalReserveUsd ? new Decimal(token.totalReserveUsd) : new Decimal(0);
  if (reserve.lt(LIQ.MIN_TOTAL_RESERVE_USD)) {
    stops.push("THIN_LIQUIDITY");
  }

  // L2: Reserve vs payment amount
  if (reserve.lt(new Decimal(paymentUsd).mul(LIQ.MIN_RESERVE_MULTIPLE))) {
    if (!stops.includes("THIN_LIQUIDITY")) {
      stops.push("THIN_FOR_AMOUNT");
    }
  }

  // L3: Stale trades
  if (token.lastTradeTimestamp !== null) {
    const lastTrade = parseInt(token.lastTradeTimestamp, 10);
    if (nowSeconds - lastTrade > LIQ.MAX_LAST_TRADE_AGE_SECONDS) {
      stops.push("STALE_TRADES");
    }
  } else if (reserve.lt(LIQ.DEEP_POOL_RESERVE_USD)) {
    // No trade timestamp on a pool that is not deep = treat as stale.
    // (CoinGecko omits the timestamp for SOL/USDC-scale pools, which must stay payable.)
    stops.push("STALE_TRADES");
  }

  // L4: Bonding curve (not graduated)
  if (token.launchpadCompleted === false) {
    stops.push("BONDING_CURVE");
  }

  // L4b: Honeypot
  if (token.isHoneypot === true) {
    stops.push("HONEYPOT");
  }

  // Cautions
  if (token.gtScore !== null && token.gtScore < LIQ.MIN_GT_SCORE_CAUTION) {
    cautions.push("LOW_SCORE");
  }
  if (token.gtVerified === false) {
    cautions.push("UNVERIFIED");
  }
  if (token.freezeAuthority && token.freezeAuthority !== "no") {
    cautions.push("FREEZE_AUTH");
  }

  const verdict: Verdict = stops.length > 0 ? "stop" : cautions.length > 0 ? "caution" : "go";
  return { verdict, stops, cautions };
}

/**
 * Post-quote evaluation: uses Jupiter's live route data.
 * L5 and L6 — called after /build returns.
 */
export function evaluateQuote(quote: QuoteInfo): { stops: StopCode[] } {
  const stops: StopCode[] = [];

  // L5: Price impact > 1%
  const impact = new Decimal(quote.priceImpactPct);
  if (impact.gt(LIQ.MAX_PRICE_IMPACT_PCT / 100)) {
    stops.push("HIGH_PRICE_IMPACT");
  }

  // L6: CG deviation > 3%
  // effective cost = inAmount (in USD) / usdcTarget (in USD)
  // cgCost = (inAmountAtomic / 10^dec) * cgPriceUsd / (usdcTargetAtomic / 1e6)
  const inUsd = new Decimal(quote.inAmountAtomic.toString())
    .div(new Decimal(10).pow(quote.inDecimals))
    .mul(new Decimal(quote.cgPriceUsd));
  const targetUsd = new Decimal(quote.usdcTargetAtomic.toString()).div(1e6);
  if (targetUsd.gt(0)) {
    const deviationPct = inUsd.div(targetUsd).minus(1).mul(100);
    if (deviationPct.gt(LIQ.MAX_CG_DEVIATION_PCT)) {
      stops.push("RATE_MISMATCH");
    }
  }

  return { stops };
}

/**
 * Balance checks.
 */
export function evaluateBalance(
  inAmountAtomic: bigint,
  spendableAtomic: bigint,
  solLamports: bigint,
  feeReserveLamports: bigint,
  isNativeSol: boolean,
): StopCode[] {
  const stops: StopCode[] = [];

  if (solLamports < feeReserveLamports + (isNativeSol ? inAmountAtomic : 0n)) {
    stops.push("NEED_SOL_FOR_FEES");
  } else if (inAmountAtomic > spendableAtomic) {
    stops.push("NOT_ENOUGH_BALANCE");
  }

  return stops;
}
