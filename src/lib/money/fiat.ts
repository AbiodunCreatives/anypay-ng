import Decimal from "decimal.js";
import { MAX_PAYMENT_FIAT, FIAT_ALLOWLIST, type FiatCurrency } from "@/config/constants";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

const FIAT_AMOUNT_RE = /^\d{1,9}(\.\d{1,2})?$/;

export type FiatValidationResult =
  | { ok: true; amount: Decimal }
  | { ok: false; code: "INVALID_FORMAT" | "AMOUNT_ZERO" | "AMOUNT_TOO_LARGE"; detail: string };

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

export function isFiatAllowed(currency: string): currency is FiatCurrency {
  return (FIAT_ALLOWLIST as readonly string[]).includes(currency.toLowerCase());
}
