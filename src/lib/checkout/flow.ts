/**
 * Checkout view state for PAJ-based scan-to-pay. Pure module (client-safe).
 *
 * Flow:
 *   1. "choose"   — buyer picks a token from the PAJ list
 *   2. "creating" — server is creating the PAJ offramp order
 *   3. "scan"     — QR shown with exact deposit address + token amount; buyer sends from wallet
 *   4. "awaiting" — tokens sent, waiting for PAJ to confirm (payment status: awaiting_payment)
 *   5. "confirmed"/ "failed" / "expired" — terminal states
 */

export type CheckoutView =
  | "loading"
  | "choose"
  | "creating"
  | "scan"
  | "awaiting"
  | "confirmed"
  | "failed"
  | "expired";

export type FlowInput = {
  status: string;
  tokensLoaded: boolean;
  selectedMint: string | null;
  choosing: boolean;
  orderReady: boolean;   // PAJ order created for selected mint
  orderCreating: boolean;
};

export function checkoutView(i: FlowInput): CheckoutView {
  if (i.status === "confirmed") return "confirmed";
  if (i.status === "expired") return "expired";
  if (i.status === "failed") return "failed";
  if (!i.tokensLoaded) return "loading";
  if (i.choosing || !i.selectedMint) return "choose";
  if (i.orderCreating) return "creating";
  if (i.status === "awaiting_payment" && i.orderReady) return "awaiting";
  if (i.orderReady) return "scan";
  return "choose";
}

export const STEP_LABELS = ["Choose a token", "Send payment", "Confirming"] as const;

export function stepIndex(view: CheckoutView): number {
  if (view === "loading" || view === "choose") return 0;
  if (view === "creating" || view === "scan" || view === "awaiting") return 1;
  return 2;
}

export function shouldPoll(view: CheckoutView): boolean {
  return view === "scan" || view === "awaiting";
}

export function countdown(untilMs: number, nowMs: number): { left: number; label: string; expired: boolean } {
  const left = Math.max(0, Math.floor((untilMs - nowMs) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  return { left, label: `${mm}:${ss}`, expired: left === 0 };
}

export function isMobileUserAgent(ua: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}
