import Decimal from "decimal.js";
import { FIAT_ALLOWLIST } from "@/config/constants";

const LOCALE_MAP: Record<string, string> = {
  ngn: "en-NG",
  usd: "en-US",
  eur: "de-DE",
  gbp: "en-GB",
  cad: "en-CA",
  aud: "en-AU",
  myr: "ms-MY",
  php: "fil-PH",
};

/**
 * Formats a Decimal fiat amount for display.
 * Uses Intl.NumberFormat so it respects the currency's locale conventions.
 */
export function formatFiat(amount: Decimal, currency: string): string {
  const cur = currency.toUpperCase();
  const locale = LOCALE_MAP[currency.toLowerCase()] ?? "en-US";
  const n = Number(amount.toFixed(2));
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: cur,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
}

/**
 * Formats a bigint token amount for display given its decimals.
 * Never uses JS number for the amount calculation.
 */
export function formatTokenAmount(amount: bigint, decimals: number, maxFrac = 6): string {
  const d = new Decimal(amount.toString()).div(new Decimal(10).pow(decimals));
  return d.toDecimalPlaces(maxFrac, Decimal.ROUND_DOWN).toFixed();
}

/**
 * Formats a USDC amount (bigint, 6 dp) for display, always showing 2 decimal places.
 */
export function formatUsdc(amount: bigint): string {
  const d = new Decimal(amount.toString()).div(new Decimal(10).pow(6));
  return d.toDecimalPlaces(2, Decimal.ROUND_DOWN).toFixed(2);
}

/** Strips control characters and RTL-override characters from untrusted strings */
export function sanitizeTokenString(s: string, maxLen = 32): string {
  return s
    .replace(/[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g, "")
    .slice(0, maxLen);
}

export { FIAT_ALLOWLIST };
