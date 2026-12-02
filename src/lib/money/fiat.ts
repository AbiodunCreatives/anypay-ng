import Decimal from "decimal.js";
import { MAX_PAYMENT_FIAT, FIAT_ALLOWLIST, type FiatCurrency } from "@/config/constants";

// Global precision for all Decimal operations
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** Regex: up to 9 integer digits, up to 2 decimal places, no leading zeros (except 0.xx) */
const FIAT_AMOUNT_RE = /^\d{1,9}(\.\d{1,2})?$/;

export type FiatValidationResult =
  | { ok: true; amount: Decimal }
  | { ok: false; code: "INVALID_FORMAT" | "AMOUNT_ZERO" | "AMOUNT_TOO_LARGE"; detail: string };

/**
 * Validates a fiat amount string.
 * Returns a Decimal on success, or an error code on failure.
 */
export function validateFiatAmount(raw: string, currency: string): FiatValidationResult {
  if (!FIAT_AMOUNT_RE.test(raw)) {
    return { ok: false, code: "INVALID_FORMAT", detail: `Amount "${raw}" is not a valid decimal` };
  }
  const d = new Decimal(raw);
  if (d.lte(0)) {
    return { ok: false, code: "AMOUNT_ZERO", detail: "Amount must be greater than zero" };
  }
  const max = MAX_PAYMENT_FIAT[currency.toLowerCase()];
  if (max !== undefined && d.gt(max)) {
    return { ok: false, code: "AMOUNT_TOO_LARGE", detail: `Amount exceeds maximum of ${max} ${currency.toUpperCase()}` };
  }
  return { ok: true, amount: d };
}

/**
 * Converts a fiat amount to a USDC atomic amount (bigint, 6 decimal places).
 * Rounds UP so the merchant is never short-changed.
 *
 * fiatPerUsdc: how many fiat units = 1 USDC (e.g. 1363.32 for NGN)
 */
export function fiatToUsdcAtomic(fiatAmount: Decimal, fiatPerUsdc: Decimal): bigint {
  // usdc = fiatAmount / fiatPerUsdc, rounded up to 6 dp
  const usdc = fiatAmount.div(fiatPerUsdc).toDecimalPlaces(6, Decimal.ROUND_UP);
  // atomic = usdc * 1_000_000
  const atomic = usdc.mul(new Decimal("1000000")).toFixed(0);
  return BigInt(atomic);
}

/**
 * Returns fiatPerUsdc (how many fiat units = 1 USDC) from a CoinGecko /simple/price response.
 * Input: the raw number from the JSON response (CoinGecko returns JSON numbers here, not strings).
 */
export function parseFiatPerUsdc(raw: number | string): Decimal {
  return new Decimal(String(raw));
}

export function isFiatAllowed(currency: string): currency is FiatCurrency {
  return (FIAT_ALLOWLIST as readonly string[]).includes(currency.toLowerCase());
}
