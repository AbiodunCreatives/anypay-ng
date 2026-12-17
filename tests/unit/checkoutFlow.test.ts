import { describe, it, expect } from "vitest";
import {
  checkoutView, stepIndex, shouldPoll, countdown, isMobileUserAgent, STEP_LABELS, type FlowInput,
} from "@/lib/checkout/flow";

const base: FlowInput = {
  status: "created",
  tokensLoaded: true,
  selectedMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  choosing: false,
  orderReady: true,
  orderCreating: false,
};

describe("checkout view state (PAJ-based flow)", () => {
  it("loading when tokens not fetched", () => {
    expect(checkoutView({ ...base, tokensLoaded: false, selectedMint: null })).toBe("loading");
  });

  it("choose when no token selected or choosing=true", () => {
    expect(checkoutView({ ...base, selectedMint: null })).toBe("choose");
    expect(checkoutView({ ...base, choosing: true })).toBe("choose");
  });

  it("creating while PAJ order is being created", () => {
    expect(checkoutView({ ...base, orderCreating: true })).toBe("creating");
  });

  it("scan when order is ready", () => {
    expect(checkoutView(base)).toBe("scan");
  });

  it("awaiting when payment is awaiting_payment and order ready", () => {
    expect(checkoutView({ ...base, status: "awaiting_payment" })).toBe("awaiting");
  });

  it("terminal states always win", () => {
    expect(checkoutView({ ...base, status: "confirmed", choosing: true })).toBe("confirmed");
    expect(checkoutView({ ...base, status: "expired", tokensLoaded: false })).toBe("expired");
    expect(checkoutView({ ...base, status: "failed", tokensLoaded: false })).toBe("failed");
  });

  it("step index follows view", () => {
    expect(STEP_LABELS).toHaveLength(3);
    expect(stepIndex("loading")).toBe(0);
    expect(stepIndex("choose")).toBe(0);
    expect(stepIndex("creating")).toBe(1);
    expect(stepIndex("scan")).toBe(1);
    expect(stepIndex("awaiting")).toBe(1);
    expect(stepIndex("confirmed")).toBe(2);
    expect(stepIndex("expired")).toBe(2);
  });

  it("polls during scan and awaiting only", () => {
    expect(shouldPoll("scan")).toBe(true);
    expect(shouldPoll("awaiting")).toBe(true);
    expect(shouldPoll("loading")).toBe(false);
    expect(shouldPoll("choose")).toBe(false);
    expect(shouldPoll("confirmed")).toBe(false);
    expect(shouldPoll("expired")).toBe(false);
  });

  it("countdown formats m:ss and clamps at zero", () => {
    expect(countdown(95_000, 0)).toEqual({ left: 95, label: "1:35", expired: false });
    expect(countdown(1_000, 5_000)).toEqual({ left: 0, label: "0:00", expired: true });
  });

  it("detects mobile user agents", () => {
    expect(isMobileUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe(true);
    expect(isMobileUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe(true);
    expect(isMobileUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe(false);
  });
});
