import { describe, it, expect, vi, afterEach } from "vitest";
import {
  startSignin, startSignup, verifySignup, merchantFromToken, saveBank,
  destroySession, indexPayment, listMerchantPayments, tokenFromRequest, sessionCookie,
} from "@/lib/merchants/service";
import { getStore } from "@/lib/payments/store";
import type { Payment } from "@/lib/payments/types";
import { toPublicMerchant } from "@/lib/merchants/types";

afterEach(() => vi.restoreAllMocks());

describe("merchant onboarding (mock auth + mock payouts)", () => {
  it("sign up -> verify -> bank, end to end", async () => {
    const started = await startSignup({ businessName: "Adebayo Gadgets", contact: "0803 000 1111" });
    expect(started).toMatchObject({ contact: "08030001111", demo: true, demoCode: "123456" });

    await expect(verifySignup({ contact: "08030001111", code: "000000" })).rejects.toThrow("CODE_WRONG");
    const { merchant, token } = await verifySignup({ contact: "08030001111", code: "123456" });
    expect(merchant.businessName).toBe("Adebayo Gadgets");
    expect((await merchantFromToken(token))?.id).toBe(merchant.id);
    await expect(verifySignup({ contact: "08030001111", code: "123456" })).rejects.toThrow("CODE_EXPIRED");

    const withBank = await saveBank(merchant, { bankCode: "058", accountNumber: "0123454821" });
    expect(withBank.accountName).toBeTruthy();
    expect(toPublicMerchant(withBank).bank).toEqual({ name: "Guaranty Trust Bank", last4: "4821", accountName: withBank.accountName });
    expect(JSON.stringify(toPublicMerchant(withBank))).not.toContain("0123454821");

    await expect(saveBank(merchant, { bankCode: "058", accountNumber: "1234560000" })).rejects.toThrow("ACCOUNT_NOT_FOUND");
    await expect(saveBank(merchant, { bankCode: "058", accountNumber: "1234569999" })).rejects.toThrow("ACCOUNT_UNAVAILABLE");
    await expect(saveBank(merchant, { bankCode: "999", accountNumber: "0123454821" })).rejects.toThrow("ACCOUNT_INVALID");

    // A confirmed payment is indexed and retrievable
    const store = await getStore();
    const pay: Payment = {
      id: "payOnboardingTest00001",
      fiatCurrency: "ngn", fiatAmount: "15000",
      status: "confirmed", createdAt: Date.now(), expiresAt: Date.now() + 3600_000,
      idempotencyKey: "k-onb", merchantId: merchant.id, note: "iPhone 12",
      paidAt: Date.now(),
    };
    await store.setPayment(pay);
    await indexPayment(merchant.id, pay.id);
    const payments = await listMerchantPayments(merchant.id);
    expect(payments.some((p) => p.id === pay.id)).toBe(true);

    await destroySession(token);
    expect(await merchantFromToken(token)).toBeNull();
  });

  it("validates input formats", async () => {
    await expect(startSignup({ businessName: "A", contact: "0803 000 2222" })).rejects.toThrow("INVALID_BUSINESS_NAME");
    await expect(startSignup({ businessName: "Shop", contact: "nope" })).rejects.toThrow("INVALID_CONTACT");
    await expect(verifySignup({ contact: "08030009999", code: "123456" })).rejects.toThrow("CODE_EXPIRED");

    expect(tokenFromRequest(new Request("http://x", { headers: { cookie: "a=1; anypay_session=tok%20en; b=2" } }))).toBe("tok en");
    expect(tokenFromRequest(new Request("http://x"))).toBeNull();
    expect(sessionCookie("t")).toContain("HttpOnly");
    expect(sessionCookie("", true)).toContain("Max-Age=0");
    expect(await merchantFromToken("x".repeat(100))).toBeNull();
  });

  it("slug lookup resolves by KV in production mode", async () => {
    const { getMerchantBySlug } = await import("@/lib/merchants/service");
    const { merchantSlugToken } = await import("@/lib/demo/token");
    await startSignup({ businessName: "Slug Shop", contact: "0803 000 5555" });
    const { merchant, token } = await verifySignup({ contact: "08030005555", code: "123456" });
    const bySlug = await getMerchantBySlug(merchant.slug);
    expect(bySlug).toMatchObject({ id: merchant.id, businessName: merchant.businessName });
    expect(await getMerchantBySlug("unknown-shop")).toBeNull();
    expect(process.env.DEMO_AUTH).toBeUndefined();
    expect(await getMerchantBySlug(merchantSlugToken(merchant))).toBeNull();
    void token;
  });

  it("sign in: existing merchants only; lockout after 5 wrong codes", async () => {
    await expect(startSignin({ contact: "08030004444" })).rejects.toThrow("NO_ACCOUNT");
    await expect(startSignin({ contact: "nope" })).rejects.toThrow("INVALID_CONTACT");
    await startSignup({ businessName: "Returning Shop", contact: "08030004444" });
    const first = await verifySignup({ contact: "08030004444", code: "123456" });
    const again = await startSignin({ contact: "0803 000 4444" });
    expect(again).toMatchObject({ contact: "08030004444", demoCode: "123456" });
    await startSignin({ contact: "08030004444" });
    const back = await verifySignup({ contact: "08030004444", code: "123456" });
    expect(back.merchant.id).toBe(first.merchant.id);
    await startSignin({ contact: "08030004444" });
    for (let i = 0; i < 5; i++) await verifySignup({ contact: "08030004444", code: "00000" + i }).catch(() => {});
    await expect(verifySignup({ contact: "08030004444", code: "123456" })).rejects.toThrow("CODE_EXPIRED");
  });
});
