import { describe, it, expect, vi, afterEach } from "vitest";
import { startSignup, verifySignup, merchantFromToken, saveBank, destroySession, indexPayment, listMerchantPayments, tokenFromRequest, sessionCookie } from "@/lib/merchants/service";
import { refreshPayout } from "@/lib/payouts/service";
import { getStore } from "@/lib/payments/store";
import type { Payment } from "@/lib/payments/types";
import { toPublicMerchant } from "@/lib/merchants/types";

afterEach(() => vi.restoreAllMocks());

describe("merchant onboarding (mock auth + mock PAJ)", () => {
  it("sign up -> code -> session -> bank -> payout, end to end", async () => {
    // 1. details
    const started = await startSignup({ businessName: "Adebayo Gadgets", contact: "0803 000 1111" });
    expect(started).toMatchObject({ contact: "08030001111", demo: true, demoCode: "123456" });

    // 2. wrong code is refused, right code signs in
    await expect(verifySignup({ contact: "08030001111", code: "000000" })).rejects.toThrow("CODE_WRONG");
    const { merchant, token } = await verifySignup({ contact: "08030001111", code: "123456" });
    expect(merchant.businessName).toBe("Adebayo Gadgets");
    expect((await merchantFromToken(token))?.id).toBe(merchant.id);
    await expect(verifySignup({ contact: "08030001111", code: "123456" })).rejects.toThrow("CODE_EXPIRED"); // single use

    // 3. bank: server re-resolves and stores the account name; browser never sees the full number
    const withBank = await saveBank(merchant, { bankCode: "058", accountNumber: "0123454821" });
    expect(withBank.accountName).toBeTruthy();
    expect(toPublicMerchant(withBank).bank).toEqual({ name: "Guaranty Trust Bank", last4: "4821", accountName: withBank.accountName });
    expect(JSON.stringify(toPublicMerchant(withBank))).not.toContain("0123454821");
    await expect(saveBank(merchant, { bankCode: "058", accountNumber: "1234560000" })).rejects.toThrow("ACCOUNT_NOT_FOUND");
    await expect(saveBank(merchant, { bankCode: "058", accountNumber: "1234569999" })).rejects.toThrow("ACCOUNT_UNAVAILABLE");
    await expect(saveBank(merchant, { bankCode: "999", accountNumber: "0123454821" })).rejects.toThrow("ACCOUNT_INVALID");

    // 4. a confirmed payment gets a (simulated) payout that completes
    const store = await getStore();
    const t0 = 1_800_000_000_000;
    const pay: Payment = {
      id: "payOnboardingTest00001", merchantWallet: "w", fiatCurrency: "ngn", fiatAmount: "15000", usdcMint: "m", usdcTargetAtomic: "10380000",
      rate: { fiatPerUsdc: "1446", source: "coingecko:/simple/price usd-coin", lastUpdatedAt: 0, fetchedAt: 0 },
      status: "confirmed", createdAt: t0, priceLockedUntil: 0, expiresAt: 0, idempotencyKey: "k-onb", attempts: [], merchantId: merchant.id, note: "iPhone 12",
    };
    await store.setPayment(pay);
    await indexPayment(merchant.id, pay.id);
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(t0 + 10);
    let p = await refreshPayout((await listMerchantPayments(merchant.id))[0]);
    expect(p.payout).toMatchObject({ mode: "mock", status: "INIT", bankName: "Guaranty Trust Bank", accountLast4: "4821" });
    expect(p.paidAt).toBe(t0 + 10);
    now.mockReturnValue(t0 + 3000);
    p = await refreshPayout(p);
    expect(p.payout?.status).toBe("PROCESSING");
    now.mockReturnValue(t0 + 20_000);
    p = await refreshPayout(p);
    expect(p.payout?.status).toBe("COMPLETED");
    expect((await store.getPayment(pay.id))?.payout?.status).toBe("COMPLETED"); // persisted

    // 5. sign out ends the session
    await destroySession(token);
    expect(await merchantFromToken(token)).toBeNull();
  });

  it("only confirmed merchant payments get payouts", async () => {
    const base = { id: "x".repeat(22), merchantWallet: "w", fiatCurrency: "ngn", fiatAmount: "1", usdcMint: "m", usdcTargetAtomic: "1",
      rate: { fiatPerUsdc: "1", source: "coingecko:/simple/price usd-coin" as const, lastUpdatedAt: 0, fetchedAt: 0 },
      createdAt: 0, priceLockedUntil: 0, expiresAt: 0, idempotencyKey: "k", attempts: [] };
    expect((await refreshPayout({ ...base, status: "created", merchantId: "m1" })).payout).toBeUndefined();
    expect((await refreshPayout({ ...base, status: "confirmed" })).payout).toBeUndefined(); // single-merchant admin flow
  });

  it("validates input and handles cookies", async () => {
    await expect(startSignup({ businessName: "A", contact: "0803 000 2222" })).rejects.toThrow("INVALID_BUSINESS_NAME");
    await expect(startSignup({ businessName: "Shop", contact: "nope" })).rejects.toThrow("INVALID_CONTACT");
    await expect(verifySignup({ contact: "08030009999", code: "123456" })).rejects.toThrow("CODE_EXPIRED"); // never started
    for (let i = 0; i < 5; i++) await startSignup({ businessName: "Shop", contact: "08030003333" }).then(() => verifySignup({ contact: "08030003333", code: "bad" + i }).catch(() => {}));
    expect(tokenFromRequest(new Request("http://x", { headers: { cookie: "a=1; anypay_session=tok%20en; b=2" } }))).toBe("tok en");
    expect(tokenFromRequest(new Request("http://x"))).toBeNull();
    expect(sessionCookie("t")).toContain("HttpOnly");
    expect(sessionCookie("", true)).toContain("Max-Age=0");
    expect(await merchantFromToken("x".repeat(100))).toBeNull();
  });
});
