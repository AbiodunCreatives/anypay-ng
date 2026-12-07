/**
 * Hosted-demo static QR: /p/[slug] resolution and buyer-initiated payment creation
 * without Redis (DEMO_AUTH=1). Everything the buyer holds is a signed token.
 * DEMO_PRICING=1 keeps CoinGecko/RPC out of the loop; no msw handlers are needed.
 */
process.env.DEMO_AUTH = "1";
process.env.DEMO_PRICING = "1";
process.env.DEMO_HMAC_SECRET = "test-demo-hmac-secret-0123456789";

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  isHostedDemo, isDemoToken, decodeMerchant, merchantSlugToken, staticDemoMerchant,
  DEMO_MERCHANT_SLUG, decodePayment,
} from "@/lib/demo/token";

let seq = 0;
const nextKey = () => `demo-idem-${Date.now()}-${++seq}`;
const freshIp = () => `10.90.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

beforeEach(() => { process.env.DEMO_AUTH = "1"; });
afterEach(() => { /* keep DEMO_AUTH on: the whole file is hosted-demo mode */ });

async function mods() {
  const [createRoute, mService] = await Promise.all([
    import("@/app/api/payments/route"),
    import("@/lib/merchants/service"),
  ]);
  return { createRoute, mService };
}

/** A merchant with a bank, as the hosted demo creates via signup + saveBank (mock payouts). */
async function bankedMerchant(name = "Funke Phones") {
  const { mService } = await mods();
  const { merchant, token } = await mService.verifySignup({ contact: "0803 999 8888", code: "123456", businessName: name });
  const withBank = await mService.saveBank(merchant, { bankCode: "058", accountNumber: "0123454821" });
  return { merchant: withBank, token };
}

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", "x-forwarded-for": freshIp(), ...headers },
  });
}

describe("hosted demo slug resolution", () => {
  it("is active", () => { expect(isHostedDemo()).toBe(true); });

  it("resolves the seeded demo merchant by its pretty slug", async () => {
    const { mService } = await mods();
    const m = await mService.getMerchantBySlug(DEMO_MERCHANT_SLUG);
    expect(m).toMatchObject({ id: "demoMerchant0001", slug: DEMO_MERCHANT_SLUG, businessName: "Adebayo Gadgets", bankCode: "058" });
  });

  it("resolves a signed merchant token used AS the slug, and the token carries no full account number", async () => {
    const { mService } = await mods();
    const { merchant } = await bankedMerchant();
    const paySlug = merchantSlugToken(merchant);
    expect(isDemoToken(paySlug)).toBe(true);
    expect(paySlug.length).toBeLessThan(500); // it must survive as a URL segment / QR payload
    expect(paySlug).not.toContain("0123454821"); // the QR is public: only the last 4 digits travel
    const resolved = await mService.getMerchantBySlug(paySlug);
    expect(resolved).toMatchObject({ id: merchant.id, businessName: merchant.businessName, bankCode: "058", accountLast4: "4821" });
  });

  it("returns null for an unknown slug and for a tampered token", async () => {
    const { mService } = await mods();
    expect(await mService.getMerchantBySlug("no-such-shop")).toBeNull();
    const bad = merchantSlugToken(staticDemoMerchant()).slice(0, -2) + "xx";
    expect(await mService.getMerchantBySlug(bad)).toBeNull();
  });

  it("paySlugFor keeps the seeded slug pretty and tokenises every other merchant", async () => {
    const { mService } = await mods();
    expect(mService.paySlugFor(staticDemoMerchant())).toBe(DEMO_MERCHANT_SLUG);
    const { merchant } = await bankedMerchant("Kola Kitchen");
    expect(isDemoToken(mService.paySlugFor(merchant))).toBe(true);
  });

  it("the merchant summary exposes paySlug for the dashboard QR", async () => {
    const [summaryRoute] = await Promise.all([import("@/app/api/merchant/summary/route")]);
    const { token, merchant } = await bankedMerchant("Tunde Threads");
    const res = await summaryRoute.GET(new Request("http://t/api/merchant/summary", {
      headers: { "x-forwarded-for": freshIp(), cookie: `anypay_session=${encodeURIComponent(token)}` },
    }));
    expect(res.status).toBe(200);
    const body = await res.json() as { merchant: { slug: string; paySlug: string } };
    expect(body.merchant.slug).toBe(merchant.slug);
    expect(isDemoToken(body.merchant.paySlug)).toBe(true);
    expect(decodeMerchant(body.merchant.paySlug)?.id).toBe(merchant.id);
  });
});

describe("buyer-initiated POST /api/payments in hosted-demo mode", () => {
  it("accepts a signed merchant token in merchantToken", async () => {
    const { createRoute } = await mods();
    const { merchant } = await bankedMerchant("Bisi Bags");
    const token = merchantSlugToken(merchant);
    const res = await createRoute.POST(post("http://t/api/payments", {
      fiatAmount: "15000", fiatCurrency: "ngn", merchantToken: token,
    }, { "idempotency-key": nextKey() }));
    expect(res.status).toBe(201);
    const body = await res.json() as { payment: { id: string; fiatAmount: string }; url: string };
    expect(isDemoToken(body.payment.id)).toBe(true); // no Redis: the payment id IS the signed state
    const decoded = decodePayment(body.payment.id);
    expect(decoded?.merchantId).toBe(merchant.id);
    expect(decoded?.bankName).toBe("Guaranty Trust Bank");
    expect(decoded?.accountLast4).toBe("4821");
    expect(decoded?.demoMerchantName).toBe("Bisi Bags");
  });

  it("accepts a signed merchant token as merchantId (what the /p page posts)", async () => {
    const { createRoute } = await mods();
    const { merchant } = await bankedMerchant("Chidi Chairs");
    const res = await createRoute.POST(post("http://t/api/payments", {
      fiatAmount: "2000", fiatCurrency: "ngn", merchantId: merchantSlugToken(merchant),
    }, { "idempotency-key": nextKey() }));
    expect(res.status).toBe(201);
    const body = await res.json() as { payment: { id: string } };
    expect(decodePayment(body.payment.id)?.merchantId).toBe(merchant.id);
  });

  it("accepts the seeded demo merchant's slug as merchantId (the /p/adebayo-gadgets QR)", async () => {
    const { createRoute } = await mods();
    const res = await createRoute.POST(post("http://t/api/payments", {
      fiatAmount: "500", fiatCurrency: "ngn", merchantId: DEMO_MERCHANT_SLUG,
    }, { "idempotency-key": nextKey() }));
    expect(res.status).toBe(201);
    const body = await res.json() as { payment: { id: string } };
    const decoded = decodePayment(body.payment.id);
    expect(decoded?.merchantId).toBe("demoMerchant0001");
    expect(decoded?.demoMerchantName).toBe("Adebayo Gadgets");
  });

  it("404s for an unknown merchant and 409 BANK_REQUIRED for a bankless merchant token", async () => {
    const { createRoute, mService } = await mods();
    const noBank = await mService.verifySignup({ contact: "0803 999 7777", code: "123456", businessName: "No Bank Shop" });
    const res = await createRoute.POST(post("http://t/api/payments", {
      fiatAmount: "1000", fiatCurrency: "ngn", merchantId: merchantSlugToken(noBank.merchant),
    }, { "idempotency-key": nextKey() }));
    expect(res.status).toBe(409);
    expect((await res.clone().json() as { error: { code: string } }).error.code).toBe("BANK_REQUIRED");
    const bad = await createRoute.POST(post("http://t/api/payments", {
      fiatAmount: "1000", fiatCurrency: "ngn", merchantId: "does-not-exist",
    }, { "idempotency-key": nextKey() }));
    expect(bad.status).toBe(404);
  });
});
