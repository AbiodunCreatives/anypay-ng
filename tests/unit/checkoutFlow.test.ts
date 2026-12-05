import { describe, it, expect } from "vitest";
import {
  checkoutView, stepIndex, shouldPoll, countdown, defaultMint, isMobileUserAgent, STEP_LABELS, type FlowInput,
} from "@/lib/checkout/flow";
import { solanaPayUrl, walletError, SOLANA_PAY_CORS } from "@/lib/solanaPay/messages";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";
const base: FlowInput = { status: "created", tokensLoaded: true, selectedMint: USDC, choosing: false, pendingMint: null };

describe("checkout view state (scan to pay, no wallet connection)", () => {
  it("walks choose -> scan -> approve -> confirming -> confirmed", () => {
    expect(checkoutView({ ...base, tokensLoaded: false, selectedMint: null })).toBe("loading");
    expect(checkoutView({ ...base, selectedMint: null })).toBe("choose");
    expect(checkoutView({ ...base, choosing: true })).toBe("choose");
    expect(checkoutView(base)).toBe("scan");
    expect(checkoutView({ ...base, status: "awaiting_signature", pendingMint: USDC })).toBe("approve");
    expect(checkoutView({ ...base, status: "submitted" })).toBe("confirming");
    expect(checkoutView({ ...base, status: "confirmed" })).toBe("confirmed");
  });

  it("a quote for another token (shopper changed token after scanning) shows the scan view, not approve", () => {
    expect(checkoutView({ ...base, status: "awaiting_signature", pendingMint: SOL })).toBe("scan");
  });

  it("terminal and failure states win over local UI state", () => {
    expect(checkoutView({ ...base, status: "expired", choosing: true })).toBe("expired");
    expect(checkoutView({ ...base, status: "failed", tokensLoaded: false })).toBe("failed");
    expect(checkoutView({ ...base, status: "confirmed", tokensLoaded: false })).toBe("confirmed");
  });

  it("step index and polling follow the view", () => {
    expect(STEP_LABELS).toHaveLength(3);
    expect([stepIndex("loading"), stepIndex("choose")]).toEqual([0, 0]);
    expect([stepIndex("scan"), stepIndex("approve"), stepIndex("failed")]).toEqual([1, 1, 1]);
    expect([stepIndex("confirming"), stepIndex("confirmed"), stepIndex("expired")]).toEqual([2, 2, 2]);
    expect(["scan", "approve", "confirming"].every((v) => shouldPoll(v as never))).toBe(true);
    expect(["loading", "choose", "failed", "confirmed", "expired"].some((v) => shouldPoll(v as never))).toBe(false);
  });

  it("countdown formats m:ss and clamps at zero", () => {
    expect(countdown(95_000, 0)).toEqual({ left: 95, label: "1:35", expired: false });
    expect(countdown(1_000, 5_000)).toEqual({ left: 0, label: "0:00", expired: true });
  });

  it("defaults to USDC, else the first token that can pay, else nothing", () => {
    expect(defaultMint([{ mint: SOL, symbol: "SOL", verdict: "go" }, { mint: USDC, symbol: "USDC", verdict: "go" }])).toBe(USDC);
    expect(defaultMint([{ mint: USDC, symbol: "USDC", verdict: "stop" }, { mint: SOL, symbol: "SOL", verdict: "caution" }])).toBe(SOL);
    expect(defaultMint([{ mint: SOL, symbol: "SOL", verdict: "stop" }])).toBeNull();
  });

  it("detects phones for the Open in wallet button", () => {
    expect(isMobileUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe(true);
    expect(isMobileUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe(true);
    expect(isMobileUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe(false);
  });
});

describe("solana pay helpers", () => {
  it("builds a spec-compliant transaction-request URL (link URL-encoded because it has a query)", () => {
    const url = solanaPayUrl("https://pay.example.com/", "abcdefghijklmnopqrstuv", USDC);
    expect(url.startsWith("solana:https%3A%2F%2Fpay.example.com%2Fapi%2Fsolana-pay%2Fabcdefghijklmnopqrstuv%3Ftoken%3D")).toBe(true);
    expect(decodeURIComponent(url.slice("solana:".length))).toBe(`https://pay.example.com/api/solana-pay/abcdefghijklmnopqrstuv?token=${USDC}`);
    expect(url.length).toBeLessThan(300); // fits the QR comfortably
  });

  it("maps refusal codes to HTTP status + a short message the wallet shows; unknown codes fall back to 500", () => {
    expect(walletError("NOT_ENOUGH_BALANCE")).toMatchObject({ status: 422 });
    expect(walletError("NOT_ENOUGH_BALANCE").message).toMatch(/scan again/);
    expect(walletError("PAYMENT_NOT_FOUND").status).toBe(404);
    expect(walletError("ALREADY_PAID").status).toBe(409);
    expect(walletError("RATE_LIMITED").status).toBe(429);
    expect(walletError("WHATEVER")).toEqual({ status: 500, message: expect.stringMatching(/Nothing was charged/) });
  });

  it("CORS is open (wallets call from anywhere) and responses are never cached", () => {
    expect(SOLANA_PAY_CORS["Access-Control-Allow-Origin"]).toBe("*");
    expect(SOLANA_PAY_CORS["Cache-Control"]).toBe("no-store");
  });
});
