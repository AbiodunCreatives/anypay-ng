import { describe, it, expect, vi, afterEach, beforeAll, afterAll, beforeEach } from "vitest";
import { setupServer } from "msw/node";
import { pajHandlers, PAJ_BANK_ADDRESS, resetPaj, pajState } from "../msw/paj";
import { startSignin, startSignup, verifySignup, merchantFromToken, saveBank, destroySession, indexPayment, listMerchantPayments, tokenFromRequest, sessionCookie, setCodeSender } from "@/lib/merchants/service";
import { refreshPayout } from "@/lib/payouts/service";
import { getStore } from "@/lib/payments/store";
import type { Payment } from "@/lib/payments/types";
import { toPublicMerchant } from "@/lib/merchants/types";

// PAJ is faked over HTTP with MSW; the email sender is a test-only fake that records codes instead of emailing.
const server = setupServer(...pajHandlers);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

const sent: { contact: string; code: string }[] = [];
let nextCode = "482913";
beforeEach(() => {
  resetPaj();
  sent.length = 0;
  nextCode = "482913";
  setCodeSender({ async send(contact) { sent.push({ contact, code: nextCode }); return { code: nextCode }; } });
});
afterEach(() => { vi.restoreAllMocks(); server.resetHandlers(); });

describe("merchant onboarding (email code + PAJ bank account)", () => {
  it("sign up -> code -> session -> bank -> payout status, end to end", async () => {
    // 1. details: the code is only sent by email, never returned to the browser
    const started = await startSignup({ businessName: "Adebayo Gadgets", contact: " Ade@Gadgets.ng " });
    expect(started).toEqual({ contact: "ade@gadgets.ng" });
    expect(sent).toEqual([{ contact: "ade@gadgets.ng", code: "482913" }]);

    // 2. wrong code is refused, right code signs in
    await expect(verifySignup({ contact: "ade@gadgets.ng", code: "000000" })).rejects.toThrow("CODE_WRONG");
    const { merchant, token } = await verifySignup({ contact: "ade@gadgets.ng", code: "482913" });
    expect(merchant.businessName).toBe("Adebayo Gadgets");
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect((await merchantFromToken(token))?.id).toBe(merchant.id);
    await expect(verifySignup({ contact: "ade@gadgets.ng", code: "482913" })).rejects.toThrow("CODE_EXPIRED"); // single use

    // 3. bank: PAJ registers the account and returns the bank's name; browser never sees the full number
    const withBank = await saveBank(merchant, { bankCode: "058", accountNumber: "0123454821" });
    expect(withBank.accountName).toBe("ADEBAYO GADGETS LTD");
    expect(withBank.pajDepositAddress).toBe(PAJ_BANK_ADDRESS);
    expect(toPublicMerchant(withBank).bank).toEqual({ name: "Guaranty Trust Bank", last4: "4821", accountName: "ADEBAYO GADGETS LTD" });
    expect(JSON.stringify(toPublicMerchant(withBank))).not.toContain("0123454821");
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(saveBank(merchant, { bankCode: "058", accountNumber: "1234560000" })).rejects.toThrow("ACCOUNT_NOT_FOUND");
    await expect(saveBank(merchant, { bankCode: "058", accountNumber: "1234569999" })).rejects.toThrow("ACCOUNT_UNAVAILABLE");
    await expect(saveBank(merchant, { bankCode: "999", accountNumber: "0123454821" })).rejects.toThrow("ACCOUNT_INVALID");

    // 4. a confirmed payment with an open PAJ order: status is read from PAJ, never a new order
    const store = await getStore();
    const t0 = 1_800_000_000_000;
    const pay: Payment = {
      id: "payOnboardingTest00001", merchantWallet: "4KSLE7EU1P7PQ8Rc4hdb2ZKq2JmWHD8UXJp7guEdyT9j", fiatCurrency: "ngn", fiatAmount: "15000",
      usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", usdcTargetAtomic: "10380000",
      rate: { fiatPerUsdc: "1446", source: "coingecko:/simple/price usd-coin", lastUpdatedAt: 0, fetchedAt: 0 },
      status: "confirmed", createdAt: t0, paidAt: t0, priceLockedUntil: 0, expiresAt: 0, idempotencyKey: "k-onb", attempts: [], merchantId: merchant.id, note: "iPhone 12",
      payout: { mode: "paj", orderId: "ord_77", depositAddress: "4KSLE7EU1P7PQ8Rc4hdb2ZKq2JmWHD8UXJp7guEdyT9j", status: "INIT", bankName: "Guaranty Trust Bank", accountLast4: "4821", accountName: "ADEBAYO GADGETS LTD", createdAt: t0, updatedAt: 0 },
    };
    await store.setPayment(pay);
    await indexPayment(merchant.id, pay.id);
    pajState.statusById.ord_77 = "PROCESSING";
    let p = await refreshPayout((await listMerchantPayments(merchant.id))[0]);
    expect(p.payout?.status).toBe("PROCESSING");
    pajState.statusById.ord_77 = "COMPLETED";
    p = await refreshPayout({ ...p, payout: { ...p.payout!, updatedAt: 0 } });
    expect(p.payout?.status).toBe("COMPLETED");
    expect((await store.getPayment(pay.id))?.payout?.status).toBe("COMPLETED"); // persisted
    expect(pajState.orders).toHaveLength(0);

    // 5. sign out ends the session
    await destroySession(token);
    expect(await merchantFromToken(token)).toBeNull();
  });

  it("refresh never creates a payout: unconfirmed payments and payments without an order are left alone", async () => {
    const base = { id: "x".repeat(22), merchantWallet: "", fiatCurrency: "ngn" as const, fiatAmount: "1", usdcMint: "m", usdcTargetAtomic: "1",
      rate: { fiatPerUsdc: "1", source: "coingecko:/simple/price usd-coin" as const, lastUpdatedAt: 0, fetchedAt: 0 },
      createdAt: 0, priceLockedUntil: 0, expiresAt: 0, idempotencyKey: "k", attempts: [] };
    expect((await refreshPayout({ ...base, status: "created", merchantId: "m1" })).payout).toBeUndefined();
    expect((await refreshPayout({ ...base, status: "confirmed", merchantId: "m1" })).payout).toBeUndefined();
    expect(pajState.orders).toHaveLength(0);
  });

  it("validates input, is email-only, rate-limits code sends and handles cookies", async () => {
    await expect(startSignup({ businessName: "A", contact: "a@b.co" })).rejects.toThrow("INVALID_BUSINESS_NAME");
    await expect(startSignup({ businessName: "Shop", contact: "nope" })).rejects.toThrow("INVALID_CONTACT");
    await expect(startSignup({ businessName: "Shop", contact: "0803 000 2222" })).rejects.toThrow("EMAIL_ONLY");
    await expect(verifySignup({ contact: "never@started.ng", code: "123456" })).rejects.toThrow("CODE_EXPIRED");
    for (let i = 0; i < 5; i++) await startSignup({ businessName: "Shop", contact: "busy@shop.ng" });
    await expect(startSignup({ businessName: "Shop", contact: "busy@shop.ng" })).rejects.toThrow("RATE_LIMITED");
    expect(sent.filter((s) => s.contact === "busy@shop.ng")).toHaveLength(5);
    expect(tokenFromRequest(new Request("http://x", { headers: { cookie: "a=1; rempa_session=tok%20en; b=2" } }))).toBe("tok en");
    expect(tokenFromRequest(new Request("http://x"))).toBeNull();
    expect(sessionCookie("t")).toContain("HttpOnly");
    expect(sessionCookie("", true)).toContain("Max-Age=0");
    expect(await merchantFromToken("x".repeat(100))).toBeNull();
  });

  it("with no email provider configured, sign-up fails clearly instead of falling back to a demo code", async () => {
    const { setCodeSender: set } = await import("@/lib/merchants/service");
    set({ async send() { throw new Error("EMAIL_NOT_CONFIGURED"); } });
    await expect(startSignup({ businessName: "Shop", contact: "noemail@shop.ng" })).rejects.toThrow("EMAIL_NOT_CONFIGURED");
  });

  it("sign in: existing merchants only, resend replaces the code, lockout after 5 wrong codes", async () => {
    await expect(startSignin({ contact: "back@shop.ng" })).rejects.toThrow("NO_ACCOUNT");
    await expect(startSignin({ contact: "nope" })).rejects.toThrow("INVALID_CONTACT");
    await startSignup({ businessName: "Returning Shop", contact: "back@shop.ng" });
    const first = await verifySignup({ contact: "back@shop.ng", code: "482913" });
    nextCode = "111111";
    expect(await startSignin({ contact: " BACK@shop.ng" })).toEqual({ contact: "back@shop.ng" });
    nextCode = "222222";
    await startSignin({ contact: "back@shop.ng" }); // resend: only the newest code works
    await expect(verifySignup({ contact: "back@shop.ng", code: "111111" })).rejects.toThrow("CODE_WRONG");
    const back = await verifySignup({ contact: "back@shop.ng", code: "222222" });
    expect(back.merchant.id).toBe(first.merchant.id);
    await startSignin({ contact: "back@shop.ng" });
    for (let i = 0; i < 5; i++) await verifySignup({ contact: "back@shop.ng", code: "00000" + i }).catch(() => {});
    await expect(verifySignup({ contact: "back@shop.ng", code: "222222" })).rejects.toThrow("CODE_EXPIRED");
  });
});
