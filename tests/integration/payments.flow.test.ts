/**
 * Integration tests, smoke-tests.md §A.2: msw (CoinGecko, Jupiter) + fake RPC + in-memory store.
 * Route handlers and services are called directly. Nothing touches the network.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { defaultHandlers } from "../msw/handlers";
import {
  SOL, USDC, SORACAT, THIN, UNPRICED, CG_BASE, rpcState, sendSpy, simSpy, sigsSpy, resetRpc, fakeRpc,
  newShopper, cgMultiAll, cgPriceAll, jsonReq, ctx, freshIp, signedInMerchant,
} from "./helpers";
import { PAJ_ORDER_ADDRESS, pajState, resetPaj } from "../msw/paj";

vi.mock("@/lib/solana/rpc", async () => {
  const h = await import("./helpers");
  return { getRpc: () => h.fakeRpc };
});

vi.setConfig({ testTimeout: 30_000 });

const server = setupServer(...defaultHandlers);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

let seq = 0;
const nextKey = () => `idem-${Date.now()}-${++seq}`;

async function mods() {
  const [create, tokens, solanaPay, status, service, store, cache, env] = await Promise.all([
    import("@/app/api/payments/route"),
    import("@/app/api/payments/[id]/tokens/route"),
    import("@/app/api/solana-pay/[paymentId]/route"),
    import("@/app/api/payments/[id]/status/route"),
    import("@/lib/payments/service"),
    import("@/lib/payments/store"),
    import("@/lib/coingecko/cache"),
    import("@/config/env"),
  ]);
  return { create, tokens, solanaPay, status, service, store, cache, env: env.env };
}

beforeEach(async () => {
  resetRpc();
  resetPaj();
  server.use(cgMultiAll, cgPriceAll);
  (await mods()).cache.clearCache();
});
afterEach(() => server.resetHandlers(...defaultHandlers));

// ── helpers ──────────────────────────────────────────────────────────────────

let merchantCookie: string | null = null;
async function defaultMerchantCookie() {
  merchantCookie ??= (await signedInMerchant()).cookie;
  return merchantCookie;
}

async function createPaymentVia(amount = "15000", key = nextKey(), cookie?: string) {
  const m = await mods();
  const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: amount, fiatCurrency: "ngn" },
    { cookie: cookie ?? await defaultMerchantCookie(), "idempotency-key": key }));
  const body = await res.clone().json() as { payment?: { id: string; usdcTargetAtomic: string }; error?: { code: string } };
  return { res, body, id: body.payment?.id as string, target: BigInt(body.payment?.usdcTargetAtomic ?? "0"), key };
}

/** The wallet's POST to the Solana Pay transaction-request endpoint. */
async function scanVia(id: string, account: string, token: string, headers: Record<string, string> = {}) {
  const m = await mods();
  const res = await m.solanaPay.POST(
    jsonReq(`http://t/api/solana-pay/${id}?token=${token}`, { account }, headers), ctx({ paymentId: id }));
  return { res, body: await res.json() as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function latestAttempt(id: string) {
  const store = await (await mods()).store.getStore();
  const p = (await store.getPayment(id))!;
  return (await store.getAttempt(p.attempts[p.attempts.length - 1]))!;
}

async function statusOf(id: string) {
  const m = await mods();
  return await (await m.status.GET(new Request("http://t/x", { headers: { "x-forwarded-for": freshIp() } }), ctx({ id }))).json() as
    { status: string; signature?: string; slot?: string; error?: { code: string }; pending?: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Payment + a direct-USDC scan; the wallet has signed and submitted (the tx is findable by reference). */
async function landedDirectUsdc(sig = "5igLanded1111111111111111111111111111111111111111111111111111111111111111111111111111") {
  const m = await mods();
  const { id, target } = await createPaymentVia();
  const shopper = await newShopper();
  rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
  rpcState.simDelta = target;
  const a = await scanVia(id, shopper.addr, USDC);
  expect(a.res.status).toBe(200);
  const attempt = await latestAttempt(id);
  rpcState.refSigs[attempt.referenceAddress] = [{ signature: sig, err: null, confirmationStatus: "confirmed" }];
  const store = await m.store.getStore();
  return { id, target, shopper, attempt, signature: sig, store, m };
}

function confirmedTx(sig: string, attempt: { referenceAddress: string; memo: string }, merchant: string, postDelta: bigint) {
  return {
    slot: 350_001_000n, blockTime: 1_796_153_600n,
    transaction: {
      signatures: [sig],
      message: {
        accountKeys: [{ pubkey: attempt.referenceAddress }],
        instructions: [{ program: "spl-memo", parsed: attempt.memo }],
      },
    },
    meta: {
      err: null,
      preTokenBalances: [{ owner: merchant, mint: USDC, uiTokenAmount: { amount: "5000000" } }],
      postTokenBalances: [{ owner: merchant, mint: USDC, uiTokenAmount: { amount: (5_000_000n + postDelta).toString() } }],
    },
  };
}

// ── create payment ───────────────────────────────────────────────────────────

describe("create payment", () => {
  it("401 without a merchant session (no admin token or anonymous path exists)", async () => {
    const m = await mods();
    const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: "15000", fiatCurrency: "ngn" },
      { "idempotency-key": nextKey() }));
    expect(res.status).toBe(401);
    const bearer = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: "15000" },
      { authorization: "Bearer test-admin-token-secret", "idempotency-key": nextKey() }));
    expect(bearer.status).toBe(401);
  });

  it("401 with a bogus session cookie", async () => {
    const { res } = await createPaymentVia("15000", nextKey(), "rempa_session=nope");
    expect(res.status).toBe(401);
  });

  it("a signed-in merchant can't create a payment for another merchant (merchantId in the body is refused)", async () => {
    const m = await mods();
    const other = await signedInMerchant({ businessName: "Other Shop" });
    const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: "15000", merchantId: other.merchant.id },
      { cookie: await defaultMerchantCookie(), "idempotency-key": nextKey() }));
    expect(res.status).toBe(400);
    const ok = await createPaymentVia("15000", nextKey(), other.cookie);
    const p = (await (await m.store.getStore()).getPayment(ok.id))!;
    expect(p.merchantId).toBe(other.merchant.id);
    expect(p.merchantName).toBe("Other Shop");
  });

  it("409 BANK_REQUIRED for a merchant with no payout bank yet", async () => {
    const noBank = await signedInMerchant({ bank: false });
    const { res, body } = await createPaymentVia("15000", nextKey(), noBank.cookie);
    expect(res.status).toBe(409);
    expect(body.error?.code).toBe("BANK_REQUIRED");
  });

  it("same Idempotency-Key and body returns the same payment", async () => {
    const a = await createPaymentVia("15000", "same-key-1");
    const b = await createPaymentVia("15000", "same-key-1");
    expect(a.res.status).toBe(201);
    expect(b.id).toBe(a.id);
  });

  it("same Idempotency-Key with a different body is 409", async () => {
    await createPaymentVia("15000", "same-key-2");
    const b = await createPaymentVia("99000", "same-key-2");
    expect(b.res.status).toBe(409);
    expect(b.body.error?.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("rounds the USDC target up from the CoinGecko rate (1363.32 NGN per USDC)", async () => {
    const { target } = await createPaymentVia("15000");
    expect(target).toBe(11_002_553n); // ceil(15000 / 1363.32 * 1e6): rounded up so the merchant is never short-changed
  });

  it("creating a payment opens no PAJ order (that happens once, on the first wallet scan)", async () => {
    const { res } = await createPaymentVia("15000");
    expect(res.status).toBe(201);
    expect(pajState.orders).toHaveLength(0);
  });
});

const SIG_A = "5" + "1".repeat(86);
const SIG_B = "4" + "2".repeat(86);
const SIG_C = "3" + "3".repeat(86);

// ── token list (no wallet) ───────────────────────────────────────────────────

describe("tokens endpoint (no wallet)", () => {
  const get = async (id: string, q = "", headers: Record<string, string> = {}) => {
    const m = await mods();
    return m.tokens.GET(new Request(`http://t/api/payments/${id}/tokens${q}`, { headers: { "x-forwarded-for": freshIp(), ...headers } }), ctx({ id }));
  };
  type Row = { mint: string; symbol: string; verdict: string; stops: string[]; estimateAtomic: string | null };

  it("lists USDC first with the exact amount, SOL as go with an estimate, unpriced catalog tokens as stop; no wallet asked", async () => {
    const { id, target } = await createPaymentVia();
    const res = await get(id);
    expect(res.status).toBe(200);
    const { tokens } = await res.json() as { tokens: Row[] };
    expect(tokens[0]).toMatchObject({ mint: USDC, symbol: "USDC", verdict: "go", estimateAtomic: target.toString() });
    const by = Object.fromEntries(tokens.map((t) => [t.mint, t]));
    expect(by[SOL].verdict).toBe("go");
    expect(BigInt(by[SOL].estimateAtomic!)).toBeGreaterThan(0n);
    // catalog tokens with no CoinGecko fixture: no price -> stop, no estimate
    const stops = tokens.filter((t) => t.verdict === "stop");
    expect(stops.length).toBeGreaterThan(0);
    expect(stops.every((t) => t.stops.includes("NO_PRICE") && t.estimateAtomic === null)).toBe(true);
    // go before stop
    const firstStop = tokens.findIndex((t) => t.verdict === "stop");
    expect(tokens.slice(0, firstStop).every((t) => t.verdict !== "stop")).toBe(true);
    expect(sigsSpy).not.toHaveBeenCalled();
  });

  it("a pasted mint gets the same liquidity gate: thin -> THIN_LIQUIDITY, graduated -> NO_PRICE, unknown mint -> NO_PRICE", async () => {
    const { id } = await createPaymentVia();
    const rows = async (mint: string) => (await (await get(id, `?mint=${mint}`)).json() as { tokens: Row[] }).tokens;
    const thin = (await rows(THIN)).find((t) => t.mint === THIN)!;
    expect(thin.verdict).toBe("stop");
    expect(thin.stops).toContain("THIN_LIQUIDITY");
    const sora = (await rows(SORACAT)).find((t) => t.mint === SORACAT)!;
    expect(sora.stops).toContain("NO_PRICE");
    rpcState.mintDecimals = null;
    const unk = (await rows(UNPRICED)).find((t) => t.mint === UNPRICED)!;
    expect(unk.verdict).toBe("stop");
    expect(unk.stops).toContain("NO_PRICE");

    const { verdictDisplay } = await import("@/lib/liquidity/copy");
    expect(verdictDisplay({ verdict: "stop", stops: thin.stops, cautions: [], symbol: "THINCOIN", fiat: "₦15,000" }).line).toMatch(/trading pools/);
  });

  it("400 for a malformed mint, 404 for an unknown payment, 403 for a foreign browser origin", async () => {
    const { id } = await createPaymentVia();
    expect((await get(id, "?mint=not-a-mint")).status).toBe(400);
    expect((await get(id, `?mint=${"z".repeat(40)}`)).status).toBe(400);
    expect((await get("a".repeat(22))).status).toBe(404);
    expect((await get(id, "", { origin: "https://evil.example", host: "t" })).status).toBe(403);
  });
});

// ── Solana Pay transaction request: GET ─────────────────────────────────────

describe("solana-pay GET", () => {
  it("returns label + absolute icon URL with open CORS, no wallet info needed", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const res = await m.solanaPay.GET(new Request(`http://t/api/solana-pay/${id}?token=${USDC}`, { headers: { "x-forwarded-for": freshIp() } }), ctx({ paymentId: id }));
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = await res.json() as { label: string; icon: string };
    expect(body.label).toBe("Test Merchant");
    expect(body.icon).toMatch(/^https?:\/\/.+\/rempa-icon\.png$/);
  });

  it("400 with a wallet-readable message for a bad payment id or token; OPTIONS preflight is 204 with CORS", async () => {
    const m = await mods();
    const bad = await m.solanaPay.GET(new Request(`http://t/x?token=${USDC}`), ctx({ paymentId: "bad" }));
    expect(bad.status).toBe(400);
    expect(bad.headers.get("access-control-allow-origin")).toBe("*");
    expect((await bad.json() as { message: string }).message).toMatch(/isn't valid/);
    const noTok = await m.solanaPay.GET(new Request(`http://t/x`), ctx({ paymentId: "a".repeat(22) }));
    expect(noTok.status).toBe(400);
    const pre = m.solanaPay.OPTIONS();
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-methods")).toContain("POST");
    expect(pre.headers.get("access-control-allow-headers")).toContain("Content-Type");
  });
});

// ── Solana Pay transaction request: POST ────────────────────────────────────

describe("solana-pay POST", () => {
  it("USDC: 200 with an unsigned tx (fee payer = account, reference included) and a message; cross-origin wallet call is allowed", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const { res, body } = await scanVia(id, shopper.addr, USDC, { origin: "https://wallet.example", host: "t" });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(body.message).toMatch(/Pay .*15,000.* to Test Merchant with 11\.002553 USDC/);
    const { getBase64Encoder, getTransactionDecoder, getCompiledTransactionMessageDecoder } = await import("@solana/kit");
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(body.transaction));
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
    expect(msg.staticAccounts[0]).toBe(shopper.addr); // fee payer is the scanning wallet
    expect(Object.values(tx.signatures).every((sgn) => sgn === null)).toBe(true); // unsigned
    const attempt = await latestAttempt(id);
    expect(msg.staticAccounts).toContain(attempt.referenceAddress);
    expect(attempt).toMatchObject({ wallet: shopper.addr, status: "awaiting_signature", path: "direct-usdc", inputSymbol: "USDC" });
    expect((await (await m.store.getStore()).getPayment(id))!.status).toBe("awaiting_signature");
    expect(sendSpy).not.toHaveBeenCalled(); // the wallet submits, never the server
  });

  it("SOL: swap path through Jupiter, pre-sign simulation without sigVerify", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.simDelta = target;
    const { res, body } = await scanVia(id, shopper.addr, SOL);
    expect(res.status).toBe(200);
    expect(body.message).toMatch(/SOL$/);
    expect(simSpy.mock.calls[0][1]).toMatchObject({ sigVerify: false });
    expect((await latestAttempt(id)).path).toBe("swap");
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("bad account, unparseable or oversized body: 400 with a message, nothing built", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const bad = await scanVia(id, "not-a-key", USDC);
    expect(bad.res.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_ACCOUNT");
    expect(bad.body.message).toMatch(/invalid account/);
    const bad2 = await scanVia(id, "z".repeat(40), USDC);
    expect(bad2.res.status).toBe(400);
    const notJson = await m.solanaPay.POST(new Request(`http://t/api/solana-pay/${id}?token=${USDC}`, {
      method: "POST", body: "{nope", headers: { "x-forwarded-for": freshIp() } }), ctx({ paymentId: id }));
    expect(notJson.status).toBe(400);
    const huge = await m.solanaPay.POST(jsonReq(`http://t/api/solana-pay/${id}?token=${USDC}`, { account: "1".repeat(32), pad: "x".repeat(2000) }), ctx({ paymentId: id }));
    expect(huge.status).toBe(400);
    expect((await (await m.store.getStore()).getPayment(id))!.attempts).toHaveLength(0);
  });

  it("unknown payment 404, expired payment 410, malformed token 400 (all with wallet messages)", async () => {
    const m = await mods();
    const shopper = await newShopper();
    const unknown = await scanVia("a".repeat(22), shopper.addr, USDC);
    expect(unknown.res.status).toBe(404);
    expect(unknown.body.message).toMatch(/couldn't find this payment/);
    const { id } = await createPaymentVia();
    const tok = await scanVia(id, shopper.addr, "not-a-mint");
    expect(tok.res.status).toBe(400);
    expect(tok.body.error.code).toBe("INVALID_MINT");
    const store = await m.store.getStore();
    const p = (await store.getPayment(id))!;
    p.expiresAt = Date.now() - 1000;
    await store.setPayment(p);
    const exp = await scanVia(id, shopper.addr, USDC);
    expect(exp.res.status).toBe(410);
    expect(exp.body.message).toMatch(/expired/);
  });

  it("insufficient liquidity: thin token 422 TOKEN_STOP/THIN_LIQUIDITY, unpriced 422 NO_PRICE; payment stays created", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: THIN, amount: 1_000_000_000n, decimals: 6 }, { mint: SORACAT, amount: 1_000_000_000n, decimals: 6 }];
    const thin = await scanVia(id, shopper.addr, THIN);
    expect(thin.res.status).toBe(422);
    expect(thin.body.error).toMatchObject({ code: "TOKEN_STOP" });
    expect(thin.body.error.detail).toContain("THIN_LIQUIDITY");
    expect(thin.body.message).toMatch(/liquidity/);
    const sora = await scanVia(id, shopper.addr, SORACAT);
    expect(sora.res.status).toBe(422);
    expect(sora.body.error.detail).toContain("NO_PRICE");
    const p = (await (await m.store.getStore()).getPayment(id))!;
    expect(p.status).toBe("created");
    expect(p.attempts).toHaveLength(0);
  });

  it("shopper lacks balance: 422 NOT_ENOUGH_BALANCE / TOKEN_NOT_IN_WALLET with a message the wallet shows", async () => {
    const { id } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 1_000_000n, decimals: 6 }];
    const low = await scanVia(id, shopper.addr, USDC);
    expect(low.res.status).toBe(422);
    expect(low.body.error.code).toBe("NOT_ENOUGH_BALANCE");
    expect(low.body.message).toMatch(/doesn't have enough/);
    rpcState.tokens = [];
    const none = await scanVia(id, shopper.addr, USDC);
    expect(none.res.status).toBe(422);
    expect(none.body.error.code).toBe("TOKEN_NOT_IN_WALLET");
  });

  it("simulation failure: 502, no tx reaches the wallet", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    rpcState.simErr = { InstructionError: [1, "Custom"] };
    const { res, body } = await scanVia(id, shopper.addr, USDC);
    expect(res.status).toBe(502);
    expect(body.transaction).toBeUndefined();
    expect(body.error.code).toBe("SIMULATION_FAILED");
  });

  it("rate limit: the 11th POST in a minute from one IP is 429 with Retry-After and CORS", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const ip = "10.250.0.1";
    const post = () => m.solanaPay.POST(new Request(`http://t/api/solana-pay/${id}?token=${USDC}`, {
      method: "POST", body: "{}", headers: { "x-forwarded-for": ip } }), ctx({ paymentId: id }));
    for (let i = 0; i < 10; i++) expect((await post()).status).toBe(400);
    const limited = await post();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    expect(limited.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("re-scan with the same wallet + token while the quote is valid returns the same tx (no second quote)", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const a = await scanVia(id, shopper.addr, USDC);
    const b = await scanVia(id, shopper.addr, USDC);
    expect(b.res.status).toBe(200);
    expect(b.body.transaction).toBe(a.body.transaction);
    const p = (await (await (await mods()).store.getStore()).getPayment(id))!;
    expect(p.attempts).toHaveLength(1);
  });

  it("re-scan after the quote expired (or with another wallet) replaces it; the old attempt is cancelled", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    await scanVia(id, shopper.addr, USDC);
    const store = await m.store.getStore();
    const first = await latestAttempt(id);
    first.quoteExpiresAt = Date.now() - 1;
    await store.setAttempt(first);
    const again = await scanVia(id, shopper.addr, USDC);
    expect(again.res.status).toBe(200);
    const second = await latestAttempt(id);
    expect(second.id).not.toBe(first.id);
    expect((await store.getAttempt(first.id))!.status).toBe("cancelled");
    const other = await newShopper();
    await scanVia(id, other.addr, USDC);
    expect((await store.getAttempt(second.id))!.status).toBe("cancelled");
    expect((await latestAttempt(id)).wallet).toBe(other.addr);
    expect((await store.getPayment(id))!.status).toBe("awaiting_signature");
  });

  it("double-pay guard: a scan after the earlier tx landed is refused (in flight, then already paid) and builds nothing", async () => {
    const { id, attempt, signature, target, store } = await landedDirectUsdc(SIG_A);
    const shopper = await newShopper();
    const inFlight = await scanVia(id, shopper.addr, USDC);
    expect(inFlight.res.status).toBe(409);
    expect(inFlight.body.error.code).toBe("ATTEMPT_IN_FLIGHT");
    expect(inFlight.body.message).toMatch(/Don't pay again/);
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, attempt, PAJ_ORDER_ADDRESS, target);
    expect((await statusOf(id)).status).toBe("confirmed");
    const paid = await scanVia(id, shopper.addr, USDC);
    expect(paid.res.status).toBe(409);
    expect(paid.body.error.code).toBe("ALREADY_PAID");
    expect((await store.getPayment(id))!.attempts).toHaveLength(1);
  });
});

// ── reference detection + verify ─────────────────────────────────────────────

describe("detect by reference", () => {
  it("before any scan the status endpoint makes no reference lookups", async () => {
    const { id } = await createPaymentVia();
    expect((await statusOf(id)).status).toBe("created");
    expect(sigsSpy).not.toHaveBeenCalled();
  });

  it("not found yet: awaiting_signature with the pending quote the wallet is showing", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    await scanVia(id, shopper.addr, USDC);
    const attempt = await latestAttempt(id);
    const st = await statusOf(id);
    expect(st.status).toBe("awaiting_signature");
    expect(st.pending).toMatchObject({ inputMint: USDC, symbol: "USDC", decimals: 6, payAmountAtomic: target.toString(), attemptId: attempt.id });
    expect(sigsSpy).toHaveBeenCalledWith(attempt.referenceAddress);
  });

  it("found and verified (amount, mint, recipient, memo): confirmed, receipt carries the signature", async () => {
    const { id, attempt, signature, target, m, store } = await landedDirectUsdc(SIG_A);
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, attempt, PAJ_ORDER_ADDRESS, target);
    const st = await statusOf(id);
    expect(st).toMatchObject({ status: "confirmed", signature, slot: "350001000" });
    const p = (await store.getPayment(id))!;
    expect(p).toMatchObject({ status: "confirmed", paidSignature: signature, paidAttemptId: attempt.id });
    expect(m.service.toPublicPayment(p).paidSignature).toBe(signature);
    expect((await store.getAttempt(attempt.id))!.status).toBe("confirmed");
  });

  it("found but only processed so far: submitted (timeline 'found on Solana'), then confirmed on a later poll", async () => {
    const { id, attempt, signature, target } = await landedDirectUsdc(SIG_A);
    rpcState.sigStatus = null;
    expect(await statusOf(id)).toMatchObject({ status: "submitted", signature });
    rpcState.sigStatus = { err: null, confirmationStatus: "finalized" };
    rpcState.tx = confirmedTx(signature, attempt, PAJ_ORDER_ADDRESS, target);
    expect((await statusOf(id)).status).toBe("confirmed");
  });

  it("amount mismatch: failed VERIFY_MISMATCH, never confirmed", async () => {
    const { id, attempt, signature, target, store } = await landedDirectUsdc(SIG_A);
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, attempt, PAJ_ORDER_ADDRESS, target - 1n);
    expect(await statusOf(id)).toMatchObject({ status: "failed", error: { code: "VERIFY_MISMATCH" } });
    const p = (await store.getPayment(id))!;
    expect(p.paidSignature).toBeUndefined();
    // the failure is sticky on later polls
    expect(await statusOf(id)).toMatchObject({ status: "failed", error: { code: "VERIFY_MISMATCH" } });
  });

  it("wrong memo or wrong recipient: failed (MEMO_MISMATCH / MERCHANT_ATA_MISSING)", async () => {
    const a = await landedDirectUsdc(SIG_A);
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(a.signature, { ...a.attempt, memo: "rempa:other:other" }, PAJ_ORDER_ADDRESS, a.target);
    expect(await statusOf(a.id)).toMatchObject({ status: "failed", error: { code: "MEMO_MISMATCH" } });
    const b = await landedDirectUsdc(SIG_B);
    rpcState.tx = confirmedTx(b.signature, b.attempt, "11111111111111111111111111111113", b.target);
    expect(await statusOf(b.id)).toMatchObject({ status: "failed", error: { code: "MERCHANT_ATA_MISSING" } });
  });

  it("the tx failed on chain: failed TX_FAILED, and a new scan can start a fresh attempt", async () => {
    const { id, attempt, shopper, store } = await landedDirectUsdc(SIG_A);
    rpcState.refSigs[attempt.referenceAddress] = [{ signature: SIG_A, err: { InstructionError: [2, "Custom"] }, confirmationStatus: "confirmed" }];
    rpcState.sigStatus = { err: { InstructionError: [2, "Custom"] }, confirmationStatus: "confirmed" };
    expect(await statusOf(id)).toMatchObject({ status: "failed", error: { code: "TX_FAILED" } });
    const retry = await scanVia(id, shopper.addr, USDC);
    expect(retry.res.status).toBe(200);
    expect((await store.getPayment(id))!.status).toBe("awaiting_signature");
  });

  it("a replaced quote's tx that still lands is credited (watched after cancellation); the newer quote is cancelled", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    await scanVia(id, shopper.addr, USDC);
    const first = await latestAttempt(id);
    const other = await newShopper();
    await scanVia(id, other.addr, USDC);
    const second = await latestAttempt(id);
    const store = await m.store.getStore();
    expect((await store.getAttempt(first.id))!.status).toBe("cancelled");

    rpcState.refSigs[first.referenceAddress] = [{ signature: SIG_A, err: null, confirmationStatus: "confirmed" }];
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(SIG_A, first, PAJ_ORDER_ADDRESS, target);
    expect(await statusOf(id)).toMatchObject({ status: "confirmed", signature: SIG_A });
    expect((await store.getAttempt(second.id))!.status).toBe("cancelled");
    expect((await store.getPayment(id))!.paidAttemptId).toBe(first.id);
  });

  it("a junk tx carrying the reference does not beat the real payment; a replaced quote's failed tx is ignored", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    await scanVia(id, shopper.addr, USDC);
    const first = await latestAttempt(id);
    first.quoteExpiresAt = Date.now() - 1;
    await (await m.store.getStore()).setAttempt(first);
    await scanVia(id, shopper.addr, USDC); // replaces the first quote
    const live = await latestAttempt(id);

    // replaced quote: only a failed tx -> ignored
    rpcState.refSigs[first.referenceAddress] = [{ signature: SIG_C, err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" }];
    expect((await statusOf(id)).status).toBe("awaiting_signature");

    // live quote: newest-first list has a junk tx (wrong amount) and the real one
    rpcState.refSigs[live.referenceAddress] = [
      { signature: SIG_B, err: null, confirmationStatus: "confirmed" },
      { signature: SIG_A, err: null, confirmationStatus: "confirmed" },
    ];
    rpcState.txBySig[SIG_A] = confirmedTx(SIG_A, live, PAJ_ORDER_ADDRESS, target);
    rpcState.txBySig[SIG_B] = confirmedTx(SIG_B, live, PAJ_ORDER_ADDRESS, 1n);
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    expect(await statusOf(id)).toMatchObject({ status: "confirmed", signature: SIG_A });
  });
});

// ── expiry ───────────────────────────────────────────────────────────────────

describe("payment expiry", () => {
  it("past expiresAt with nothing landed: expired; scans and token lists are 410", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const store = await m.store.getStore();
    const p = (await store.getPayment(id))!;
    p.expiresAt = Date.now() - 1000;
    await store.setPayment(p);
    expect((await statusOf(id)).status).toBe("expired");
    const shopper = await newShopper();
    expect((await scanVia(id, shopper.addr, USDC)).res.status).toBe(410);
    const t = await m.tokens.GET(new Request(`http://t/x`, { headers: { "x-forwarded-for": freshIp() } }), ctx({ id }));
    expect(t.status).toBe(410);
  });

  it("a payment that landed just before the link expired is still credited (detection runs before expiry)", async () => {
    const { id, attempt, signature, target, store } = await landedDirectUsdc(SIG_A);
    const p = (await store.getPayment(id))!;
    p.expiresAt = Date.now() - 1000;
    await store.setPayment(p);
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, attempt, PAJ_ORDER_ADDRESS, target);
    expect((await statusOf(id)).status).toBe("confirmed");
  });

  it("a submitted payment is never expired by the TTL (the signature must resolve first)", async () => {
    const { id, store } = await landedDirectUsdc(SIG_A);
    rpcState.sigStatus = null;
    expect((await statusOf(id)).status).toBe("submitted");
    const p = (await store.getPayment(id))!;
    p.expiresAt = Date.now() - 1000;
    await store.setPayment(p);
    expect((await statusOf(id)).status).toBe("submitted");
  });
});

// keep unused imports honest
void http; void HttpResponse; void CG_BASE; void fakeRpc;
