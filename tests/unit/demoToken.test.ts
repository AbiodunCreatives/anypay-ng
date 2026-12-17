import { afterEach, describe, expect, it } from "vitest";
import { compactPayment, decodePayment, inflatePayment, isHostedDemo, decodeMerchant, signPayment, signPayload, verifyPayload } from "@/lib/demo/token";
import { startSignin, startSignup, verifySignup } from "@/lib/merchants/service";
import type { Payment } from "@/lib/payments/types";

describe("demo tokens", () => {
  it("round-trips a signed payload", () => {
    const token = signPayload({ a: 1, b: "x" });
    expect(token.startsWith("d.")).toBe(true);
    expect(verifyPayload(token)).toEqual({ a: 1, b: "x" });
    expect(verifyPayload(token.slice(0, -1) + "x")).toBeNull();
  });

  it("signs and decodes a payment (PAJ model — no usdcTargetAtomic)", () => {
    const base: Payment = {
      id: "x",
      fiatCurrency: "ngn",
      fiatAmount: "15000",
      status: "created",
      createdAt: 1,
      expiresAt: 3,
      idempotencyKey: "k",
      merchantId: "m1",
      note: "Phone case",
      bankName: "Zenith Bank",
      accountLast4: "4321",
      rate: { fiatPerUsdc: "1650", source: "paj:/pub/v2/rate", fetchedAt: 1 },
    };
    const token = signPayment(base, "Funke Phones");
    const p = decodePayment(token);
    expect(p?.fiatAmount).toBe("15000");
    expect(p?.demoMerchantName).toBe("Funke Phones");
    expect(p?.note).toBe("Phone case");
    expect(p?.bankName).toBe("Zenith Bank");
    expect(p?.accountLast4).toBe("4321");
    expect(p?.id).toBe(token);
    expect(p?.rate?.fiatPerUsdc).toBe("1650");
    // compact + inflate round-trip
    const compact = compactPayment(base, "Funke Phones");
    const inflated = inflatePayment(token, compact);
    expect(inflated.fiatAmount).toBe("15000");
    expect(inflated.rate?.fiatPerUsdc).toBe("1650");
  });
});

describe("hosted demo auth", () => {
  afterEach(() => { delete process.env.DEMO_AUTH; });

  it("accepts 123456 for any email when DEMO_AUTH=1, even without a stored code", async () => {
    process.env.DEMO_AUTH = "1";
    expect(isHostedDemo()).toBe(true);
    const started = await startSignup({ businessName: "Funke Phones", contact: "funke@shop.com" });
    expect(started.demoCode).toBe("123456");
    await expect(verifySignup({ contact: "funke@shop.com", code: "000000", businessName: "Funke Phones" })).rejects.toThrow("CODE_WRONG");
    const { merchant, token } = await verifySignup({ contact: "funke@shop.com", code: "123456", businessName: "Funke Phones" });
    expect(merchant.businessName).toBe("Funke Phones");
    expect(merchant.contact).toBe("funke@shop.com");
    expect(decodeMerchant(token)?.id).toBe(merchant.id);
  });

  it("lets sign-in start for an email that has no account yet", async () => {
    process.env.DEMO_AUTH = "1";
    const started = await startSignin({ contact: "new.merchant@shop.com" });
    expect(started.demoCode).toBe("123456");
    const { merchant } = await verifySignup({ contact: "new.merchant@shop.com", code: "123456" });
    expect(merchant.businessName).toBe("Demo shop");
  });
});
