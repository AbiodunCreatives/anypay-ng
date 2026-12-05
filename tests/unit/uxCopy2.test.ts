import { describe, it, expect, vi } from "vitest";
import { describePayment, payoutStepLabel } from "@/lib/checkout/copy";
import { createPaymentRequest } from "@/lib/ui/createPayment";
import { formatFull, formatReference, formatWhen, isOnChainSignature } from "@/lib/ui/format";

describe("buyer copy", () => {
  it("never says merchant gets USDC for bank-settled shops, and labels demo", () => {
    expect(describePayment({ settlesToBank: true, demo: true, fiat: "₦15,000", usdc: "10.37" }).shopGets).toMatch(/Demo/);
    expect(describePayment({ settlesToBank: true, demo: false, fiat: "₦15,000", usdc: "10.37" }).shopGets).toBe("The shop receives ₦15,000 in its bank");
    expect(describePayment({ fiat: "₦15,000", usdc: "10.37" })).toMatchObject({ youPay: "You pay about 10.37 USDC", shopRow: "10.37 USDC" });
  });
  it("payout step: hidden without a bank, labelled demo in mock mode", () => {
    expect(payoutStepLabel({})).toBeNull();
    expect(payoutStepLabel({ settlesToBank: true, demo: true })).toContain("(demo)");
    expect(payoutStepLabel({ settlesToBank: true })).toBe("Naira sent to the merchant's bank");
  });
});

describe("createPaymentRequest", () => {
  const input = { amount: "15000", note: "x", idempotencyKey: "k1" };
  const res = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it("returns the id and sends the idempotency key", async () => {
    const f = res(201, { payment: { id: "abc" } });
    expect(await createPaymentRequest(input, f)).toEqual({ ok: true, id: "abc" });
    expect((f as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].headers["idempotency-key"]).toBe("k1");
  });
  it("reports 401, API errors and network failures so the UI can recover", async () => {
    expect(await createPaymentRequest(input, res(401, {}))).toMatchObject({ ok: false, unauthorized: true });
    expect(await createPaymentRequest(input, res(409, { error: { code: "BANK_REQUIRED" } }))).toEqual({ ok: false, code: "BANK_REQUIRED" });
    expect(await createPaymentRequest(input, res(500, "nope"))).toEqual({ ok: false, code: "INTERNAL" });
    expect(await createPaymentRequest(input, vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toEqual({ ok: false, code: "NETWORK" });
  });
});

describe("time and reference formatting", () => {
  it("uses one 12-hour WAT format", () => {
    const t = Date.parse("2026-12-05T21:24:00+01:00");
    expect(formatFull(t)).toBe("5 Dec 2026, 9:24 PM WAT");
    expect(formatWhen(t, t)).toBe("Today, 9:24 PM");
    expect(formatWhen(t, t + 86_400_000)).toMatch(/^Yesterday, 9:24 PM$/);
    expect(formatWhen(t, t + 5 * 86_400_000)).toBe("5 Dec, 9:24 PM");
    // 23:30 WAT is still 5 Dec in WAT even though it is 22:30 UTC
    expect(formatWhen(Date.parse("2026-12-05T23:30:00+01:00"), Date.parse("2026-12-05T23:50:00+01:00"))).toBe("Today, 11:30 PM");
  });
  it("hides simulated signatures", () => {
    expect(isOnChainSignature("demo-simulated")).toBe(false);
    expect(isOnChainSignature("5".repeat(64))).toBe(true);
    expect(isOnChainSignature(undefined)).toBe(false);
  });
  it("groups references", () => {
    expect(formatReference("demoPaidPayment0000001")).toBe("AP-DEMOPA");
    expect(formatReference("d.abc.tlhQk6splk6yhCBT9vy2DK")).toBe("AP-TLHQK6");
  });
});
