/**
 * Checkout view state for scan-to-pay. Pure module (client-safe), unit tested.
 * The shopper never connects a wallet: pick a token -> scan (or open in wallet) -> approve once in the wallet
 * -> the server finds the tx by reference -> confirmed.
 */

export type CheckoutView = "loading" | "choose" | "scan" | "approve" | "confirming" | "confirmed" | "failed" | "expired";

export type FlowInput = {
  status: string; // payment status from the server
  tokensLoaded: boolean;
  selectedMint: string | null;
  choosing: boolean; // the shopper opened the token list
  pendingMint: string | null; // mint of the quote a wallet has received (status.pending)
};

export function checkoutView(i: FlowInput): CheckoutView {
  if (i.status === "confirmed") return "confirmed";
  if (i.status === "expired") return "expired";
  if (i.status === "submitted") return "confirming";
  if (i.status === "failed") return "failed";
  if (!i.tokensLoaded) return "loading";
  if (i.choosing || !i.selectedMint) return "choose";
  if (i.status === "awaiting_signature" && i.pendingMint === i.selectedMint) return "approve";
  return "scan";
}

export const STEP_LABELS = ["Choose a token", "Scan and approve", "Confirming"] as const;

export function stepIndex(view: CheckoutView): number {
  if (view === "loading" || view === "choose") return 0;
  if (view === "scan" || view === "approve" || view === "failed") return 1;
  return 2;
}

/** Poll the status endpoint while a wallet might be acting on the QR. */
export function shouldPoll(view: CheckoutView): boolean {
  return view === "scan" || view === "approve" || view === "confirming";
}

export function countdown(untilMs: number, nowMs: number): { left: number; label: string; expired: boolean } {
  const left = Math.max(0, Math.floor((untilMs - nowMs) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  return { left, label: `${mm}:${ss}`, expired: left === 0 };
}

/** Pick the default token: USDC (no swap) when it can pay, else the first token that can. */
export function defaultMint(tokens: { mint: string; symbol: string; verdict: string }[]): string | null {
  const usdc = tokens.find((t) => t.symbol === "USDC" && t.verdict !== "stop");
  return usdc?.mint ?? tokens.find((t) => t.verdict !== "stop")?.mint ?? null;
}

export function isMobileUserAgent(ua: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}
