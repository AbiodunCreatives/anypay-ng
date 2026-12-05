/**
 * Integration tests, smoke-tests.md §A.2: msw (CoinGecko, Jupiter) + fake RPC + in-memory store.
 * Route handlers and services are called directly. Nothing touches the network.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { defaultHandlers } from "../msw/handlers";
import {
  SOL, USDC, SORACAT, THIN, UNPRICED, ADMIN, CG_BASE, rpcState, sendSpy, simSpy, resetRpc, fakeRpc,
  newShopper, signAttemptTx, cgMultiAll, cgPriceAll, jsonReq, ctx, freshIp,
} from "./helpers";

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
  const [create, tokens, attempts, submit, status, service, store, cache, env] = await Promise.all([
    import("@/app/api/payments/route"),
    import("@/app/api/payments/[id]/tokens/route"),
    import("@/app/api/payments/[id]/attempts/route"),
    import("@/app/api/payments/[id]/attempts/[aid]/submit/route"),
    import("@/app/api/payments/[id]/status/route"),
    import("@/lib/payments/service"),
    import("@/lib/payments/store"),
    import("@/lib/coingecko/cache"),
    import("@/config/env"),
  ]);
  return { create, tokens, attempts, submit, status, service, store, cache, env: env.env };
}

beforeEach(async () => {
  resetRpc();
  server.use(cgMultiAll, cgPriceAll);
  (await mods()).cache.clearCache();
});
afterEach(() => server.resetHandlers(...defaultHandlers));

// ── helpers ──────────────────────────────────────────────────────────────────

async function createPaymentVia(amount = "15000", key = nextKey()) {
  const m = await mods();
  const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: amount, fiatCurrency: "ngn" },
    { authorization: `Bearer ${ADMIN}`, "idempotency-key": key }));
  const body = await res.clone().json() as { payment?: { id: string; usdcTargetAtomic: string }; error?: { code: string } };
  return { res, body, id: body.payment?.id as string, target: BigInt(body.payment?.usdcTargetAtomic ?? "0"), key };
}

async function attemptVia(id: string, wallet: string, inputMint: string) {
  const m = await mods();
  const res = await m.attempts.POST(jsonReq(`http://t/api/payments/${id}/attempts`, { wallet, inputMint }), ctx({ id }));
  return { res, body: await res.json() as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function submitVia(id: string, aid: string, signed: string) {
  const m = await mods();
  const res = await m.submit.POST(jsonReq(`http://t/x`, { signedTransactionBase64: signed }), ctx({ id, aid }));
  return { res, body: await res.json() as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Payment + a direct-USDC attempt, signed and submitted. Returns everything status tests need. */
async function submittedDirectUsdc() {
  const m = await mods();
  const { id, target } = await createPaymentVia();
  const shopper = await newShopper();
  rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
  rpcState.simDelta = target;
  const a = await attemptVia(id, shopper.addr, USDC);
  expect(a.res.status).toBe(201);
  const signed = await signAttemptTx(a.body.transactionBase64, shopper.kp);
  const s = await submitVia(id, a.body.attemptId, signed);
  expect(s.res.status).toBe(200);
  const store = await m.store.getStore();
  const attempt = (await store.getAttempt(a.body.attemptId))!;
  return { id, target, shopper, aid: a.body.attemptId as string, signed, signature: s.body.signature as string, attempt, store, m };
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
  it("401 without an admin token", async () => {
    const m = await mods();
    const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: "15000", fiatCurrency: "ngn" },
      { "idempotency-key": nextKey() }));
    expect(res.status).toBe(401);
  });

  it("401 with a wrong admin token", async () => {
    const m = await mods();
    const res = await m.create.POST(jsonReq("http://t/api/payments", { fiatAmount: "15000", fiatCurrency: "ngn" },
      { authorization: "Bearer nope", "idempotency-key": nextKey() }));
    expect(res.status).toBe(401);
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

  it("503 MERCHANT_NOT_READY when the merchant USDC account does not exist", async () => {
    rpcState.merchantAtaExists = false;
    const { res, body } = await createPaymentVia("15000");
    expect(res.status).toBe(503);
    expect(body.error?.code).toBe("MERCHANT_NOT_READY");
  });
});

// ── token list ───────────────────────────────────────────────────────────────

describe("tokens endpoint", () => {
  it("lists SOL and USDC as go; a thin token, a delisted/unpriced token and an unknown mint as stop, with friendly copy", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [
      { mint: USDC, amount: 50_000_000n, decimals: 6 },
      { mint: THIN, amount: 1_000_000n, decimals: 6 },
      { mint: SORACAT, amount: 1_000_000n, decimals: 6 },
      { mint: UNPRICED, amount: 5_000_000n, decimals: 6 },
    ];
    const res = await m.tokens.GET(
      new Request(`http://t/api/payments/${id}/tokens?wallet=${shopper.addr}`, { headers: { "x-forwarded-for": freshIp() } }),
      ctx({ id }));
    expect(res.status).toBe(200);
    const { tokens } = await res.json() as { tokens: { mint: string; verdict: string; stops: string[] }[] };
    const by = Object.fromEntries(tokens.map((t) => [t.mint, t]));
    expect(by[SOL].verdict).toBe("go");
    expect(by[USDC].verdict).toBe("go");
    expect(by[THIN].verdict).toBe("stop");
    expect(by[THIN].stops).toContain("THIN_LIQUIDITY");
    expect(by[SORACAT].verdict).toBe("stop"); // graduated, CoinGecko price is now null
    expect(by[SORACAT].stops).toEqual(["NO_PRICE"]);
    expect(by[UNPRICED].verdict).toBe("stop");
    expect(by[UNPRICED].stops).toContain("NO_PRICE");
    // go tokens sort before stop tokens
    const firstStop = tokens.findIndex((t) => t.verdict === "stop");
    expect(tokens.slice(0, firstStop).every((t) => t.verdict === "go")).toBe(true);

    const { verdictDisplay } = await import("@/lib/liquidity/copy");
    const thin = verdictDisplay({ verdict: "stop", stops: by[THIN].stops, cautions: [], symbol: "THINCOIN", fiat: "₦15,000" });
    expect(thin.line).toMatch(/trading pools/);
    const nop = verdictDisplay({ verdict: "stop", stops: by[UNPRICED].stops, cautions: [], symbol: "XYZ", fiat: "₦15,000" });
    expect(nop.line).toMatch(/live price/);
  });

  it("400 for an invalid wallet, 404 for an unknown payment", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const bad = await m.tokens.GET(new Request(`http://t/x?wallet=not-a-wallet`, { headers: { "x-forwarded-for": freshIp() } }), ctx({ id }));
    expect(bad.status).toBe(400);
    const shopper = await newShopper();
    const missing = await m.tokens.GET(new Request(`http://t/x?wallet=${shopper.addr}`, { headers: { "x-forwarded-for": freshIp() } }), ctx({ id: "a".repeat(22) }));
    expect(missing.status).toBe(404);
  });
});

// ── attempts ─────────────────────────────────────────────────────────────────

describe("create attempt", () => {
  it("a thin token is rejected with 422 TOKEN_STOP / THIN_LIQUIDITY and the payment stays created", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: THIN, amount: 1_000_000_000n, decimals: 6 }];
    const { res, body } = await attemptVia(id, shopper.addr, THIN);
    expect(res.status).toBe(422);
    expect(body.error.code).toBe("TOKEN_STOP");
    expect(body.error.detail).toContain("THIN_LIQUIDITY");
    const p = (await (await m.store.getStore()).getPayment(id))!;
    expect(p.status).toBe("created");
    expect(p.attempts).toHaveLength(0);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("an unpriced token (SORACAT after graduation) is rejected with NO_PRICE", async () => {
    const { id } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: SORACAT, amount: 1_000_000_000n, decimals: 6 }];
    const { res, body } = await attemptVia(id, shopper.addr, SORACAT);
    expect(res.status).toBe(422);
    expect(body.error.detail).toContain("NO_PRICE");
  });

  it("SOL (mock Jupiter + simulate) returns 201 with a transaction, payment is awaiting_signature", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.simDelta = target;
    const { res, body } = await attemptVia(id, shopper.addr, SOL);
    expect(res.status).toBe(201);
    expect(typeof body.transactionBase64).toBe("string");
    expect(body.display.merchantGets).toBe(target.toString());
    expect(body.quoteExpiresAt).toBeGreaterThan(Date.now());
    const p = (await (await m.store.getStore()).getPayment(id))!;
    expect(p.status).toBe("awaiting_signature");
    expect(simSpy.mock.calls[0][1]).toMatchObject({ sigVerify: false }); // pre-sign simulation
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("NOT_ENOUGH_BALANCE (422) when the shopper holds too little USDC", async () => {
    const { id } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 1_000_000n, decimals: 6 }];
    const { res, body } = await attemptVia(id, shopper.addr, USDC);
    expect(res.status).toBe(422);
    expect(body.error.code).toBe("NOT_ENOUGH_BALANCE");
  });

  it("simulation failure (502) never reaches the wallet", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    rpcState.simErr = { InstructionError: [1, "Custom"] };
    const { res, body } = await attemptVia(id, shopper.addr, USDC);
    expect(res.status).toBe(502);
    expect(body.error.code).toBe("SIMULATION_FAILED");
  });

  it("the shopper can change token: a second attempt after awaiting_signature cancels the first", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const first = await attemptVia(id, shopper.addr, USDC);
    expect(first.res.status).toBe(201);
    const second = await attemptVia(id, shopper.addr, USDC);
    expect(second.res.status).toBe(201);
    const store = await m.store.getStore();
    expect((await store.getAttempt(first.body.attemptId))!.status).toBe("cancelled");
    expect((await store.getAttempt(second.body.attemptId))!.status).toBe("awaiting_signature");
    expect((await store.getPayment(id))!.status).toBe("awaiting_signature");
    // the cancelled attempt can no longer be submitted
    const signed = await signAttemptTx(first.body.transactionBase64, shopper.kp);
    const s = await submitVia(id, first.body.attemptId, signed);
    expect(s.res.status).toBe(409);
    expect(sendSpy).not.toHaveBeenCalled();
  });
});

// ── submit ───────────────────────────────────────────────────────────────────

describe("submit", () => {
  it("after quoteExpiresAt: 410 QUOTE_EXPIRED and nothing is sent", async () => {
    const m = await mods();
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const a = await attemptVia(id, shopper.addr, USDC);
    const store = await m.store.getStore();
    const att = (await store.getAttempt(a.body.attemptId))!;
    att.quoteExpiresAt = Date.now() - 1;
    await store.setAttempt(att);
    const signed = await signAttemptTx(a.body.transactionBase64, shopper.kp);
    const s = await submitVia(id, a.body.attemptId, signed);
    expect(s.res.status).toBe(410);
    expect(s.body.error.code).toBe("QUOTE_EXPIRED");
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("a tampered message is 422 WALLET_MODIFIED_TX and nothing is sent", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const a = await attemptVia(id, shopper.addr, USDC);
    // wallet "validly" signs a message whose last byte (inside the transfer/memo data) was changed
    const signed = await signAttemptTx(a.body.transactionBase64, shopper.kp, (b) => { b[b.length - 1] ^= 0x01; return b; });
    const s = await submitVia(id, a.body.attemptId, signed);
    expect(s.res.status).toBe(422);
    expect(s.body.error.code).toBe("WALLET_MODIFIED_TX");
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("a signature from a different key is rejected and nothing is sent", async () => {
    const { id, target } = await createPaymentVia();
    const shopper = await newShopper();
    const attacker = await newShopper();
    rpcState.tokens = [{ mint: USDC, amount: 50_000_000n, decimals: 6 }];
    rpcState.simDelta = target;
    const a = await attemptVia(id, shopper.addr, USDC);
    // the attacker key is not a required signer, so signing with it cannot yield a valid shopper signature
    await expect(signAttemptTx(a.body.transactionBase64, attacker.kp)).rejects.toBeDefined();
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("valid submit sends once; submitting the same bytes again returns the same signature without re-sending", async () => {
    const { id, signed, signature, aid, m } = await submittedDirectUsdc();
    expect(signature).toBeTruthy();
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(simSpy.mock.calls.at(-1)![1]).toMatchObject({ sigVerify: true }); // post-sign simulation
    const again = await submitVia(id, aid, signed);
    expect(again.res.status).toBe(200);
    expect(again.body.signature).toBe(signature);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect((await (await m.store.getStore()).getPayment(id))!.status).toBe("submitted");
  });

  it("a second attempt while one is submitted is 409 ATTEMPT_IN_FLIGHT", async () => {
    const { id, shopper } = await submittedDirectUsdc();
    const { res, body } = await attemptVia(id, shopper.addr, USDC);
    expect(res.status).toBe(409);
    expect(body.error.code).toBe("ATTEMPT_IN_FLIGHT");
  });
});

// ── status / confirmation ────────────────────────────────────────────────────

describe("status", () => {
  it("RPC returns err: payment failed (TX_FAILED), the public view never looks paid", async () => {
    const { id, m } = await submittedDirectUsdc();
    rpcState.sigStatus = { err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" };
    const res = await m.status.GET(new Request("http://t/x"), ctx({ id }));
    const body = await res.json() as { status: string; error?: { code: string }; signature?: string };
    expect(body.status).toBe("failed");
    expect(body.error?.code).toBe("TX_FAILED");
    const p = (await (await m.store.getStore()).getPayment(id))!;
    const pub = m.service.toPublicPayment(p);
    expect(pub.status).toBe("failed");
    expect(pub.paidSignature).toBeUndefined();
    expect(JSON.stringify(pub)).not.toMatch(/"paid"\s*:\s*true|confirmed/);
  });

  it("not landed and block height past lastValidBlockHeight: failed BLOCKHASH_EXPIRED, retry allowed", async () => {
    const { id, shopper, attempt, m } = await submittedDirectUsdc();
    rpcState.sigStatus = null;
    rpcState.blockHeight = BigInt(attempt.lastValidBlockHeight) + 1n;
    const body = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string; error?: { code: string } };
    expect(body).toMatchObject({ status: "failed", error: { code: "BLOCKHASH_EXPIRED" } });
    // retry: a fresh attempt is accepted again
    rpcState.simDelta = BigInt((await (await m.store.getStore()).getPayment(id))!.usdcTargetAtomic);
    const retry = await attemptVia(id, shopper.addr, USDC);
    expect(retry.res.status).toBe(201);
    expect((await (await m.store.getStore()).getPayment(id))!.status).toBe("awaiting_signature");
  });

  it("not landed yet, blockhash still valid: stays submitted and rebroadcasts (not as a first send)", async () => {
    const { id, m } = await submittedDirectUsdc();
    rpcState.sigStatus = null;
    rpcState.blockHeight = 10n;
    const body = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string };
    expect(body.status).toBe("submitted");
    expect(sendSpy).toHaveBeenCalledTimes(2);
    expect((sendSpy.mock.calls[1] as unknown[])[1]).toMatchObject({ skipPreflight: true });
  });

  it("confirmed on chain but the merchant delta does not match: failed VERIFY_MISMATCH, never confirmed", async () => {
    const { id, signature, attempt, target, m } = await submittedDirectUsdc();
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, attempt, m.env.MERCHANT_WALLET, target - 1n);
    const body = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string; error?: { code: string } };
    expect(body).toMatchObject({ status: "failed", error: { code: "VERIFY_MISMATCH" } });
    const p = (await (await m.store.getStore()).getPayment(id))!;
    expect(p.status).toBe("failed");
    expect(p.paidSignature).toBeUndefined();
    expect(m.service.toPublicPayment(p).paidSignature).toBeUndefined();
  });

  it("confirmed on chain with a wrong memo: failed MEMO_MISMATCH, never confirmed", async () => {
    const { id, signature, attempt, target, m } = await submittedDirectUsdc();
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, { ...attempt, memo: "anypay:other:other" }, m.env.MERCHANT_WALLET, target);
    const body = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string; error?: { code: string } };
    expect(body).toMatchObject({ status: "failed", error: { code: "MEMO_MISMATCH" } });
  });

  it("confirmed on chain and verified: confirmed, and the receipt data carries the signature", async () => {
    const { id, signature, attempt, target, m } = await submittedDirectUsdc();
    rpcState.sigStatus = { err: null, confirmationStatus: "confirmed" };
    rpcState.tx = confirmedTx(signature, attempt, m.env.MERCHANT_WALLET, target);
    const body = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string; signature?: string; slot?: string };
    expect(body).toMatchObject({ status: "confirmed", signature, slot: "350001000" });
    const p = (await (await m.store.getStore()).getPayment(id))!;
    expect(p.status).toBe("confirmed");
    expect(p.paidSignature).toBe(signature);
    expect(p.paidAttemptId).toBe(attempt.id);
    // a confirmed payment cannot be paid again
    const again = await attemptVia(id, "11111111111111111111111111111113", USDC);
    expect(again.res.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_PAID");
  });
});

// ── expiry ───────────────────────────────────────────────────────────────────

describe("payment expiry", () => {
  it("past expiresAt with no submitted attempt: status expired, new attempts and token lists are 410", async () => {
    const m = await mods();
    const { id } = await createPaymentVia();
    const store = await m.store.getStore();
    const p = (await store.getPayment(id))!;
    p.expiresAt = Date.now() - 1000;
    await store.setPayment(p);

    const st = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string };
    expect(st.status).toBe("expired");
    const shopper = await newShopper();
    const a = await attemptVia(id, shopper.addr, USDC);
    expect(a.res.status).toBe(410);
    const t = await m.tokens.GET(new Request(`http://t/x?wallet=${shopper.addr}`, { headers: { "x-forwarded-for": freshIp() } }), ctx({ id }));
    expect(t.status).toBe(410);
  });

  it("a submitted payment is never expired by the TTL (the signature must resolve first)", async () => {
    const { id, m, store } = await submittedDirectUsdc();
    const p = (await store.getPayment(id))!;
    p.expiresAt = Date.now() - 1000;
    await store.setPayment(p);
    rpcState.sigStatus = null;
    rpcState.blockHeight = 10n;
    const st = await (await m.status.GET(new Request("http://t/x"), ctx({ id }))).json() as { status: string };
    expect(st.status).toBe("submitted");
  });
});

// keep unused imports honest
void http; void HttpResponse; void CG_BASE; void fakeRpc;
