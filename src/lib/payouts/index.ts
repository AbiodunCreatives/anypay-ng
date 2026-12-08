import "server-only";
import type { PayoutsProvider } from "./types";
import { MockPayouts } from "./mock";
import { PajPayouts } from "./paj";

let _p: PayoutsProvider | null = null;

/** PAYOUTS_MODE=mock (default) simulates everything and the UI labels it Demo. PAYOUTS_MODE=paj wires real PAJ Cash v2. */
export function getPayouts(): PayoutsProvider {
  if (_p) return _p;
  if (process.env.PAYOUTS_MODE === "paj") {
    const apiKey = process.env.PAJ_API_KEY;
    const webhookSecret = process.env.PAJ_WEBHOOK_SECRET;
    const baseUrl = process.env.PAJ_BASE_URL ?? "https://api.paj.cash/pub/v2";
    const usdcMint = process.env.PAJ_USDC_MINT ?? process.env.USDC_MINT ?? "";
    const appOrigin = process.env.APP_ORIGIN ?? "";
    if (!apiKey) throw new Error("PAJ_API_KEY is required when PAYOUTS_MODE=paj");
    if (!webhookSecret) throw new Error("PAJ_WEBHOOK_SECRET is required when PAYOUTS_MODE=paj");
    _p = new PajPayouts(apiKey, webhookSecret, baseUrl, usdcMint, `${appOrigin}/api/webhooks/paj`);
  } else {
    _p = new MockPayouts();
  }
  return _p;
}

export function isDemoPayouts(): boolean {
  return getPayouts().mode === "mock";
}
