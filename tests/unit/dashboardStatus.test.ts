import { describe, it, expect } from "vitest";
import { merchantStatus, matchesFilter, merchantTimeline, STATUS_LABEL } from "@/lib/payouts/status";
import { summarize } from "@/lib/merchants/summary";
import type { Payment, PayoutRecord } from "@/lib/payments/types";

const payout = (status: PayoutRecord["status"]): PayoutRecord => ({ mode: "paj", orderId: "o", depositAddress: "11111111111111111111111111111112", status, bankName: "GTBank", accountLast4: "4821", accountName: "X", createdAt: 0, updatedAt: 0 });

describe("merchant status mapping", () => {
  it("open payments are Waiting", () => {
    for (const s of ["created", "quoting", "liquidity_check", "awaiting_signature", "submitted"] as const) expect(merchantStatus({ status: s })).toBe("waiting");
  });
  it("confirmed is Paid until the payout completes, then Naira sent; a payout error is Failed", () => {
    expect(merchantStatus({ status: "confirmed" })).toBe("paid");
    expect(merchantStatus({ status: "confirmed", payout: { status: "INIT" } })).toBe("paid");
    expect(merchantStatus({ status: "confirmed", payout: { status: "PROCESSING" } })).toBe("paid");
    expect(merchantStatus({ status: "confirmed", payout: { status: "COMPLETED" } })).toBe("naira_sent");
    expect(merchantStatus({ status: "confirmed", payout: { status: "ERROR" } })).toBe("failed");
  });
  it("failed and expired map through", () => {
    expect(merchantStatus({ status: "failed" })).toBe("failed");
    expect(merchantStatus({ status: "expired" })).toBe("expired");
    expect(STATUS_LABEL.naira_sent).toBe("Naira sent");
  });
  it("filters: Open is waiting only, Paid is paid + naira sent", () => {
    expect(matchesFilter("waiting", "open")).toBe(true);
    expect(matchesFilter("paid", "open")).toBe(false);
    expect(matchesFilter("paid", "paid")).toBe(true);
    expect(matchesFilter("naira_sent", "paid")).toBe(true);
    expect(matchesFilter("failed", "paid")).toBe(false);
    expect(matchesFilter("expired", "all")).toBe(true);
  });
  it("timeline: waiting -> paid -> naira sent, and a payout failure is shown on the last step", () => {
    expect(merchantTimeline("waiting").map((s) => s.state)).toEqual(["active", "todo", "todo"]);
    expect(merchantTimeline("paid").map((s) => s.state)).toEqual(["done", "done", "active"]);
    expect(merchantTimeline("naira_sent").map((s) => s.state)).toEqual(["done", "done", "done"]);
    expect(merchantTimeline("failed").map((s) => s.state)).toEqual(["done", "done", "error"]);
    expect(merchantTimeline("naira_sent")[2].label).toBe("Naira sent to your bank");
    expect(merchantTimeline("paid")[2].label).toBe("Naira on its way to your bank");
  });
});

describe("dashboard summary", () => {
  const NOW = Date.parse("2026-12-05T21:00:00+01:00"); // 9 PM WAT
  const mk = (id: string, amount: string, createdAt: number, o: Partial<Payment> = {}): Payment => ({
    id, merchantWallet: "w", fiatCurrency: "ngn", fiatAmount: amount, usdcMint: "m", usdcTargetAtomic: "1",
    rate: { fiatPerUsdc: "1", source: "coingecko:/simple/price usd-coin", lastUpdatedAt: 0, fetchedAt: 0 },
    status: "created", createdAt, priceLockedUntil: 0, expiresAt: 0, idempotencyKey: id, attempts: [], ...o,
  });
  it("sums only payments verified today (WAT) and sorts newest first", () => {
    const today = Date.parse("2026-12-05T10:00:00+01:00");
    const yesterdayLate = Date.parse("2026-12-04T23:30:00+01:00");
    const r = summarize([
      mk("a", "250000", today, { status: "confirmed", paidAt: today, payout: payout("COMPLETED") }),
      mk("b", "15000", today + 1000, { status: "confirmed", paidAt: today + 1000 }),
      mk("c", "9999", today + 2000), // waiting: not counted
      mk("d", "7000", yesterdayLate, { status: "confirmed", paidAt: yesterdayLate }), // 23:30 WAT yesterday: not today
    ], NOW);
    expect(r.receivedToday).toBe(265000);
    expect(r.countToday).toBe(2);
    expect(r.payments.map((p) => p.id)).toEqual(["c", "b", "a", "d"]);
    expect(r.payments.find((p) => p.id === "a")?.status).toBe("naira_sent");
    expect(r.payments.find((p) => p.id === "a")?.payout).toEqual({ status: "COMPLETED", bankName: "GTBank", accountLast4: "4821" });
  });
  it("tracks naira in transit and payouts needing attention", () => {
    const t = Date.parse("2026-12-05T10:00:00+01:00");
    const r = summarize([
      mk("a", "1000", t, { status: "confirmed", paidAt: t, payout: payout("PROCESSING") }),
      mk("b", "2000", t, { status: "confirmed", paidAt: t }), // confirmed, order not created yet: in transit
      mk("c", "4000", t, { status: "confirmed", paidAt: t, payout: payout("COMPLETED") }),
      mk("d", "8000", t, { status: "confirmed", paidAt: t, payout: payout("ERROR") }),
      mk("e", "16000", t), // waiting
    ], NOW);
    expect(r.inTransit).toBe(3000);
    expect(r.needsAttention).toBe(1);
  });
  it("does not expose account name or order id", () => {
    const r = summarize([mk("a", "1", NOW, { status: "confirmed", payout: payout("INIT") })], NOW);
    expect(JSON.stringify(r)).not.toContain("accountName");
    expect(JSON.stringify(r)).not.toContain("orderId");
  });
});
