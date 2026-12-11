import "server-only";
import { env } from "@/config/env";
import type { PayoutsProvider } from "./types";
import { PajPayouts } from "./paj";

let _p: PayoutsProvider | null = null;

/** Real PAJ Cash v2 offramp. There is no simulated mode: missing keys fail loudly. */
export function getPayouts(): PayoutsProvider {
  if (_p) return _p;
  if (!env.PAJ_API_KEY) throw new Error("PAJ_API_KEY is not set: naira payouts can't run");
  if (!env.PAJ_WEBHOOK_SECRET) throw new Error("PAJ_WEBHOOK_SECRET is not set: PAJ webhooks can't be verified");
  _p = new PajPayouts(
    env.PAJ_API_KEY,
    env.PAJ_WEBHOOK_SECRET,
    env.PAJ_BASE_URL,
    env.USDC_MINT,
    `${env.APP_ORIGIN.replace(/\/$/, "")}/api/webhooks/paj`,
  );
  return _p;
}

