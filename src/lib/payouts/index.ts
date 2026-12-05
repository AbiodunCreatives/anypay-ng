import "server-only";
import type { PayoutsProvider } from "./types";
import { MockPayouts } from "./mock";
import { PajPayouts } from "./paj";

let _p: PayoutsProvider | null = null;

/** PAYOUTS_MODE=mock (default) simulates everything and the UI labels it Demo. PAYOUTS_MODE=paj is not wired yet. */
export function getPayouts(): PayoutsProvider {
  if (_p) return _p;
  _p = process.env.PAYOUTS_MODE === "paj" ? new PajPayouts() : new MockPayouts();
  return _p;
}

export function isDemoPayouts(): boolean {
  return getPayouts().mode === "mock";
}
