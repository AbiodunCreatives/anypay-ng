/**
 * PAJ Cash v2 payout path: one offramp order per payment, opened on the first wallet scan, USDC routed to the
 * order's address, status from webhooks (signed) or a read-only refresh. PAJ is faked with MSW (tests/msw/paj.ts).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { setupServer } from "msw/node";
import { defaultHandlers } from "../msw/handlers";
import { PAJ_ORDER_ADDRESS, pajState, resetPaj } from "../msw/paj";
import {
  USDC, rpcState, resetRpc, newShopper, cgMultiAll, cgPriceAll, jsonReq, ctx, freshIp, signedInMerchant, merchantAta,
} from "./helpers";

vi.mock("@/lib/solana/rpc", async () => {
  const h = await import("./helpers");
  return { getRpc: () => h.fakeRpc };
});
vi.setConfig({ testTimeout: 30_000 });

const server = setupServer(...defaultHandlers);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

async function mods() {
  const [create, shop, solanaPay, status, payoutRoute, webhook, store, cache, payouts] = await Promise.all([
    import("@/app/api/payments/route"),
    import("@/app/api/m/[slug]/payments/route"),
    import("@/app/api/solana-pay/[paymentId]/route"),
    import("@/app/api/payments/[id]/status/route"),
    import("@/app/api/payments/[id]/payout/route"),
    import("@/app/api/webhooks/paj/route"),
    import("@/lib/payments/store"),
    import("@/lib/coingecko/cache"),
    import("@/lib/payouts/service"),
  ]);
  return { create, shop, solanaPay, status, payoutRoute, webhook, store: await store.getStore(), cache, payouts };
}

beforeEach(async () => {
  resetRpc();
  resetPaj();
  server.use(cgMultiAll, cgPriceAll);
  (await mods()).cache.clearCache();
});
afterEach(() => { server.resetHandlers(...defaultHandlers); vi.restoreAllMocks(); });

let seq = 0;
const key = () => `pk-${Date.now()}-${++seq}`;

async function newPayment(amount = "15000", businessName = "Mama Put Kitchen") {
  const m = await mods();
  const { cookie, merchant } = await signedInMerchant({ businessName });
  const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: amount }, { cookie, "idempotency-key": key() }));
  expect(res.status).toBe(201);
  const body = await res.json() as { payment: { id: string; usdcTargetAtomic: string } };
  return { id: body.payment.id, target: BigInt(body.payment.usdcTargetAtomic), merchant };
}

async function scan(id: string, account: string) {
  const m = await mods();
  const res = await m.solanaPay.POST(jsonReq(`http://t/api/solana-pay/${id}?token=${USDC}`, { account }), ctx({ paymentId: id }));
  return { res, body: await res.json() as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function signed(body: unknown, ts = Math.floor(Date.now() / 1000), secret = process.env.PAJ_WEBHOOK_SECRET!) {
  const raw = JSON.stringify(body);
  const sig = createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
  return new Request("http://t/api/webhooks/paj", {
    method: "POST", body: raw, headers: { "content-type": "application/json", "x-paj-timestamp": String(ts), "x-paj-signature": `v1=${sig}` },
  });
}

describe("PAJ offramp order (routing + exactly once)", () => {
  it("first scan opens one order and the USDC goes to the order address (its USDC account is created idempotently)", async () => {
    const m = await mods();
    const { id, target } = await newPayment();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;

    const { res, body } = await scan(id, shopper.addr);
    expect(res.status).toBe(200);
    expect(pajState.orders).toHaveLength(1);
    expect(pajState.orders[0].body).toMatchObject({
      bankCode: "058", accountNumber: "0123454821", currency: "NGN", fiatAmount: 15000, mint: USDC, chain: "SOLANA",
      referenceId: id, webhookURL: "https://rempa.test/api/webhooks/paj",
    });

    const p = (await m.store.getPayment(id))!;
    expect(p.merchantWallet).toBe(PAJ_ORDER_ADDRESS);
    expect(p.payout).toMatchObject({ mode: "paj", orderId: "ord_1", depositAddress: PAJ_ORDER_ADDRESS, status: "INIT", bankName: "Guaranty Trust Bank", accountLast4: "4821" });

    const { getBase64Encoder, getTransactionDecoder, getCompiledTransactionMessageDecoder } = await import("@solana/kit");
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(body.transaction));
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
    expect(msg.staticAccounts).toContain(await merchantAta(PAJ_ORDER_ADDRESS));
    expect(msg.staticAccounts).toContain("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"); // create-ATA-idempotent for the destination
    expect(body.message).toMatch(/to Mama Put Kitchen with/);
  });

  it("re-scans, other wallets, concurrent scans, status polls and payout reads never open a second order", async () => {
    const m = await mods();
    const { id, target } = await newPayment();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const wallets = await Promise.all([newShopper(), newShopper(), newShopper()]);
    const results = await Promise.all(wallets.map((w) => scan(id, w.addr)));
    expect(results.some((r) => r.res.status === 200)).toBe(true);
    await scan(id, wallets[0].addr);
    for (let i = 0; i < 3; i++) {
      await m.status.GET(new Request("http://t/x", { headers: { "x-forwarded-for": freshIp() } }), ctx({ id }));
      await m.payoutRoute.GET(new Request("http://t/x", { headers: { "x-forwarded-for": freshIp() } }), ctx({ id }));
    }
    expect(pajState.orders).toHaveLength(1);
  });

  it("PAJ down: the wallet gets 503 PAYOUT_UNAVAILABLE, nothing is built, and a later scan can open the order", async () => {
    const m = await mods();
    const { id, target } = await newPayment();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    vi.spyOn(console, "error").mockImplementation(() => {});
    pajState.orderFails = true;
    const bad = await scan(id, shopper.addr);
    expect(bad.res.status).toBe(503);
    expect(bad.body.error.code).toBe("PAYOUT_UNAVAILABLE");
    expect(bad.body.transaction).toBeUndefined();
    expect((await m.store.getPayment(id))!.payout).toBeUndefined();
    pajState.orderFails = false;
    expect((await scan(id, shopper.addr)).res.status).toBe(200);
    expect((await m.store.getPayment(id))!.payout?.orderId).toBe("ord_2");
  });

  it("a merchant without a bank can't get an order (MERCHANT_NOT_READY), and a non-Solana address is refused", async () => {
    const m = await mods();
    const { id, target, merchant } = await newPayment();
    await m.store.setKV(`merchant:${merchant.id}`, { ...merchant, bankCode: undefined, accountNumber: undefined });
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const r = await scan(id, shopper.addr);
    expect(r.res.status).toBe(409);
    expect(r.body.error.code).toBe("MERCHANT_NOT_READY");
    expect(pajState.orders).toHaveLength(0);

    const p2 = await newPayment();
    pajState.orderAddress = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpcState.simDelta = p2.target;
    expect((await scan(p2.id, shopper.addr)).body.error.code).toBe("PAYOUT_UNAVAILABLE");
  });

  it("uses PAJ's USDC quote for the naira price when it is close to ours; ignores one that is way off", async () => {
    const m = await mods();
    const { id, target } = await newPayment("15000");
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    pajState.orderAmount = 11.25; // ~2% above the CoinGecko target of 11.002553
    rpcState.simDelta = 11_250_000n;
    expect((await scan(id, shopper.addr)).res.status).toBe(200);
    const p = (await m.store.getPayment(id))!;
    expect(p.usdcTargetAtomic).toBe("11250000");
    expect(p.rate.source).toBe("paj:/offramp");
    expect(p.payout?.quotedUsdcAtomic).toBe("11250000");
    expect(target).toBe(11_002_553n);

    const other = await newPayment("15000");
    pajState.orderAmount = 11_002_553; // atomic units by mistake: far outside the band
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rpcState.simDelta = other.target;
    expect((await scan(other.id, shopper.addr)).res.status).toBe(200);
    expect((await m.store.getPayment(other.id))!.usdcTargetAtomic).toBe(other.target.toString());
  });
});

describe("payout status (webhook + read-only refresh)", () => {
  async function confirmedWithOrder() {
    const m = await mods();
    const { id, target } = await newPayment();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    await scan(id, shopper.addr);
    const p = (await m.store.getPayment(id))!;
    await m.store.setPayment({ ...p, status: "confirmed", paidAt: Date.now() });
    return { id, m };
  }

  it("a correctly signed webhook moves the status; terminal states stick; other orders for the same reference are ignored", async () => {
    const { id, m } = await confirmedWithOrder();
    const ok = await m.webhook.POST(signed({ id: "ord_1", status: "PROCESSING", referenceId: id }));
    expect(ok.status).toBe(200);
    expect((await m.store.getPayment(id))!.payout?.status).toBe("PROCESSING");
    await m.webhook.POST(signed({ id: "ord_999", status: "ERROR", referenceId: id }));
    expect((await m.store.getPayment(id))!.payout?.status).toBe("PROCESSING");
    await m.webhook.POST(signed({ id: "ord_1", status: "COMPLETED", referenceId: id }));
    await m.webhook.POST(signed({ id: "ord_1", status: "ERROR", referenceId: id }));
    expect((await m.store.getPayment(id))!.payout?.status).toBe("COMPLETED");
  });

  it("rejects a wrong signature, a wrong secret, a stale timestamp and a missing header (401), changing nothing", async () => {
    const { id, m } = await confirmedWithOrder();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = { id: "ord_1", status: "COMPLETED", referenceId: id };
    expect((await m.webhook.POST(signed(body, undefined, "whsec_wrong"))).status).toBe(401);
    expect((await m.webhook.POST(signed(body, Math.floor(Date.now() / 1000) - 3600))).status).toBe(401);
    const noSig = new Request("http://t/api/webhooks/paj", { method: "POST", body: JSON.stringify(body) });
    expect((await m.webhook.POST(noSig)).status).toBe(401);
    expect((await m.store.getPayment(id))!.payout?.status).toBe("INIT");
  });

  it("the read-only refresh reads GET /transaction/{id}, is throttled, and logs PAJ errors instead of throwing", async () => {
    const { id, m } = await confirmedWithOrder();
    const p = (await m.store.getPayment(id))!;
    await m.store.setPayment({ ...p, payout: { ...p.payout!, updatedAt: Date.now() - 60_000 } });
    pajState.statusById.ord_1 = "COMPLETED";
    const after = await m.payouts.refreshPayout((await m.store.getPayment(id))!);
    expect(after.payout?.status).toBe("COMPLETED");
    expect(pajState.orders).toHaveLength(1);

    const fresh = await confirmedWithOrder();
    const q = (await m.store.getPayment(fresh.id))!;
    pajState.statusById[q.payout!.orderId] = "COMPLETED";
    expect((await m.payouts.refreshPayout(q)).payout?.status).toBe("INIT"); // updated < 15 s ago: throttled

    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    server.use((await import("msw")).http.get("https://api.paj.cash/pub/v2/transaction/:id", () => new Response("down", { status: 500 })));
    const stale = { ...q, payout: { ...q.payout!, updatedAt: 0 } };
    expect((await m.payouts.refreshPayout(stale)).payout?.status).toBe("INIT");
    expect(err).toHaveBeenCalled();
  });
});

describe("shop page payments + wallet label", () => {
  it("POST /api/m/[slug]/payments creates a payment that settles to that shop only", async () => {
    const m = await mods();
    const { merchant } = await signedInMerchant({ businessName: "Hanga Frames", slug: "hanga-frames-test" });
    const res = await m.shop.POST(jsonReq("http://t/api/m/hanga-frames-test/payments", { fiatAmount: "5000" }, { "idempotency-key": key() }), ctx({ slug: "hanga-frames-test" }));
    expect(res.status).toBe(201);
    const { payment } = await res.json() as { payment: { id: string } };
    const p = (await m.store.getPayment(payment.id))!;
    expect(p).toMatchObject({ merchantId: merchant.id, merchantName: "Hanga Frames", fiatCurrency: "ngn" });

    const extra = await m.shop.POST(jsonReq("http://t/x", { fiatAmount: "5000", merchantId: "someone-else" }, { "idempotency-key": key() }), ctx({ slug: "hanga-frames-test" }));
    expect(extra.status).toBe(400);
    const missing = await m.shop.POST(jsonReq("http://t/x", { fiatAmount: "5000" }, { "idempotency-key": key() }), ctx({ slug: "no-such-shop" }));
    expect(missing.status).toBe(404);
  });

  it("the Solana Pay GET label is the merchant's own business name", async () => {
    const m = await mods();
    const { id } = await newPayment("2000", "Iya Basira Foods");
    const res = await m.solanaPay.GET(new Request(`http://t/api/solana-pay/${id}?token=${USDC}`, { headers: { "x-forwarded-for": freshIp() } }), ctx({ paymentId: id }));
    expect((await res.json() as { label: string }).label).toBe("Iya Basira Foods");
  });
});
