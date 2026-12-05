import "server-only";
import { nanoid } from "nanoid";
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import { address, isAddress, type Signature } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

import { env } from "@/config/env";
import {
  PAYMENT_TTL_SECONDS, PRICE_LOCK_SECONDS, QUOTE_TTL_SECONDS,
  SLIPPAGE_LIQUID_BPS, SLIPPAGE_THIN_BPS,
  LIQUID_RESERVE_USD, FEE_RESERVE_LAMPORTS, MAX_TX_BYTES,
  JUPITER_MAX_BYTES_INITIAL, WSOL_MINT,
} from "@/config/constants";
import { getStore } from "./store";
import { transition, canStartAttempt, type PaymentStatus } from "./stateMachine";
import type { Payment, Attempt, PublicPayment } from "./types";
import { toPublicPayout } from "./publicPayout";
import { validateFiatAmount, fiatToUsdcAtomic, isFiatAllowed } from "@/lib/money/fiat";
import { ceilDiv, toScaledBigint, formatUnits } from "@/lib/money/units";
import { getFiatRate, getTokenPrices, getTokensMulti } from "@/lib/coingecko/client";
import { getSupportedCurrencies } from "@/lib/coingecko/client";
import { jupiterBuild } from "@/lib/jupiter/client";
import { getRpc } from "@/lib/solana/rpc";
import { getSolBalance, getTokenAccounts, spendableSol, validateWalletAddress } from "@/lib/solana/balances";
import { buildPaymentTx } from "@/lib/solana/buildPaymentTx";
import { simulateForMerchantDelta } from "@/lib/solana/simulateAndSubmit";
import { inspectTx, type InspectExpect } from "@/lib/solana/inspectTx";
import { verifyPayment } from "@/lib/solana/verify";
import { evaluateTokenPreQuote, evaluateQuote, evaluateBalance } from "@/lib/liquidity/rules";
import { JUPITER_PROGRAM_ADDRESS } from "@/config/programs";
import { MAINNET_CATALOG, DEVNET_CATALOG, type CatalogToken } from "@/config/tokens";

// ── Create Payment ────────────────────────────────────────────────────────────

/** Placeholder rate for the hosted demo only (DEMO_PRICING=1). Not a market price. */
const DEMO_NGN_PER_USDC = 1450;

export async function createPayment(opts: {
  fiatCurrency: string;
  fiatAmount: string;
  idempotencyKey: string;
  /** set when a signed-in merchant creates the link */
  merchantId?: string;
  note?: string;
  merchantName?: string;
  bankName?: string;
  accountLast4?: string;
}): Promise<Payment> {
  const store = await getStore();

  // Idempotency check
  const existing = await store.getByIdempotencyKey(opts.idempotencyKey);
  if (existing) {
    // Same key, same request: return the original. Same key, different request: refuse.
    const sameBody = existing.fiatCurrency === opts.fiatCurrency.toLowerCase() && existing.fiatAmount === opts.fiatAmount;
    if (!sameBody) throw new Error("IDEMPOTENCY_KEY_REUSED");
    return existing;
  }

  // Validate currency
  const fiat = opts.fiatCurrency.toLowerCase();
  if (!isFiatAllowed(fiat)) throw Object.assign(new Error("CURRENCY_NOT_ALLOWED"), { currency: fiat });
  const demo = env.DEMO_PRICING === "1";
  const supported = demo ? ["ngn"] : await getSupportedCurrencies();
  if (!supported.includes(fiat)) throw Object.assign(new Error("CURRENCY_NOT_SUPPORTED"), { currency: fiat });

  // Validate amount
  const amountResult = validateFiatAmount(opts.fiatAmount, fiat);
  if (!amountResult.ok) throw Object.assign(new Error(amountResult.code), { detail: amountResult.detail });

  // Get live fiat rate
  const rate = demo
    ? { fiatPerUsdc: new Decimal(DEMO_NGN_PER_USDC), lastUpdatedAt: Math.floor(Date.now() / 1000), fetchedAt: Math.floor(Date.now() / 1000) }
    : await getFiatRate(fiat);

  // Compute USDC target (rounded up)
  const usdcTargetAtomic = fiatToUsdcAtomic(amountResult.amount, rate.fiatPerUsdc);

  // Check merchant USDC ATA exists
  const rpc = demo ? null : getRpc();
  const [merchantUsdcAta] = await findAssociatedTokenPda({
    owner: address(env.MERCHANT_WALLET),
    mint: address(env.USDC_MINT),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  try {
    if (!rpc) throw new Error("DEMO_SKIP");
    const ataInfo = await rpc.getAccountInfo(merchantUsdcAta, { commitment: "confirmed", encoding: "base64" }).send();
    if (ataInfo.value === null) {
      throw new Error("MERCHANT_NOT_READY");
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "MERCHANT_NOT_READY") throw e;
    if (msg !== "DEMO_SKIP") 
    console.error("[MERCHANT_NOT_READY] ATA check failed:", msg);
    if (msg !== "DEMO_SKIP") throw new Error("MERCHANT_NOT_READY");
  }

  const now = Date.now();
  let payment: Payment = {
    id: nanoid(22),
    merchantWallet: env.MERCHANT_WALLET,
    fiatCurrency: fiat,
    fiatAmount: opts.fiatAmount,
    usdcMint: env.USDC_MINT,
    usdcTargetAtomic: usdcTargetAtomic.toString(),
    rate: {
      fiatPerUsdc: rate.fiatPerUsdc.toString(),
      source: demo ? "demo:fixed-rate" : "coingecko:/simple/price usd-coin",
      lastUpdatedAt: rate.lastUpdatedAt,
      fetchedAt: rate.fetchedAt,
    },
    status: "created",
    createdAt: now,
    priceLockedUntil: now + PRICE_LOCK_SECONDS * 1000,
    expiresAt: now + PAYMENT_TTL_SECONDS * 1000,
    idempotencyKey: opts.idempotencyKey,
    attempts: [],
    ...(opts.merchantId ? { merchantId: opts.merchantId } : {}),
    ...(opts.note ? { note: opts.note } : {}),
    ...(opts.merchantName ? { demoMerchantName: opts.merchantName } : {}),
    ...(opts.bankName ? { bankName: opts.bankName } : {}),
    ...(opts.accountLast4 ? { accountLast4: opts.accountLast4 } : {}),
  };

  if ((await import("@/lib/demo/token")).isHostedDemo()) {
    const { signPayment, inflatePayment, compactPayment } = await import("@/lib/demo/token");
    const id = signPayment(payment, payment.demoMerchantName);
    payment = inflatePayment(id, compactPayment(payment, payment.demoMerchantName));
  }
  await store.setPayment(payment);
  return payment;
}

// ── Get Public Payment View ───────────────────────────────────────────────────

export function toPublicPayment(payment: Payment, merchantName: string = env.MERCHANT_NAME, payoutsDemo = false): PublicPayment {
  return {
    id: payment.id,
    merchantName,
    ...(payment.note ? { note: payment.note } : {}),
    ...(payment.merchantId ? { settlesToBank: true, payoutsDemo } : {}),
    ...(payment.paidAt ? { paidAt: payment.paidAt } : {}),
    ...(payment.payout ? { payout: toPublicPayout(payment.payout) } : {}),
    fiatCurrency: payment.fiatCurrency,
    fiatAmount: payment.fiatAmount,
    usdcTargetAtomic: payment.usdcTargetAtomic,
    status: payment.status,
    expiresAt: payment.expiresAt,
    rate: payment.rate,
    paidSignature: payment.paidSignature,
    paidSlot: payment.paidSlot,
  };
}

// ── Token Discovery (no wallet) ──────────────────────────────────────────────

export type TokenListItem = {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  decimals: number;
  priceUsd: string | null;
  /** Indicative amount the shopper will pay (atomic, CoinGecko price + slippage buffer). The exact amount is built at scan time. */
  estimateAtomic: string | null;
  verdict: "go" | "caution" | "stop";
  stops: string[];
  cautions: string[];
  reasons: string[];
};

/** Same sizing the quote uses (CoinGecko price, slippage + 30 bps buffer), so the estimate is close to the wallet amount. */
function estimateInput(usdcTarget: bigint, priceUsd: string, decimals: number, slippageBps: number): bigint {
  const cgScaled = toScaledBigint(new Decimal(priceUsd), 6);
  if (cgScaled <= 0n) return 0n;
  return ceilDiv(usdcTarget * 10n ** BigInt(decimals) * (10_000n + BigInt(slippageBps + 30)), cgScaled * 10_000n);
}

/**
 * Tokens the shopper can choose from, without a wallet: USDC first, then the catalog, plus an optional pasted mint.
 * Every non-USDC row carries a live CoinGecko liquidity verdict; balances are unknown and checked only at scan time.
 */
export async function getCheckoutTokens(paymentId: string, extraMint?: string | null): Promise<TokenListItem[]> {
  if (extraMint && !isAddress(extraMint)) throw new Error("INVALID_MINT");
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: paymentId });
  if (Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");

  const usdcTarget = BigInt(payment.usdcTargetAtomic);
  const paymentUsd = new Decimal(payment.usdcTargetAtomic).div(1e6).toNumber();
  const catalog: CatalogToken[] = [...(env.SOLANA_CLUSTER === "mainnet" ? MAINNET_CATALOG : DEVNET_CATALOG)];
  if (extraMint && extraMint !== env.USDC_MINT && !catalog.some((t) => t.mint === extraMint)) {
    catalog.push({ mint: extraMint, symbol: "", name: "", decimals: -1 });
  }
  const mints = catalog.map((t) => t.mint);
  const [cgPrices, cgMulti] = await Promise.all([
    getTokenPrices(mints).catch(() => ({} as Record<string, string | null>)),
    getTokensMulti(mints).catch(() => [] as Awaited<ReturnType<typeof getTokensMulti>>),
  ]);
  const cgByAddr = new Map(cgMulti.map((t) => [t.address, t]));

  const items: TokenListItem[] = [{
    mint: env.USDC_MINT, symbol: "USDC", name: "USD Coin", logoUrl: null, decimals: 6, priceUsd: "1",
    estimateAtomic: usdcTarget.toString(), verdict: "go", stops: [], cautions: [], reasons: [],
  }];

  for (const t of catalog) {
    const cg = cgByAddr.get(t.mint);
    const priceUsd = cg?.price_usd ?? cgPrices[t.mint] ?? null;
    const isSol = t.mint === WSOL_MINT;
    let decimals = t.decimals >= 0 ? t.decimals : (cg?.decimals ?? null);
    if (decimals === null) {
      decimals = await getRpc().getTokenSupply(address(t.mint), { commitment: "confirmed" }).send()
        .then((r) => r.value.decimals).catch(() => null);
    }
    const ev = evaluateTokenPreQuote({
      priceUsd,
      totalReserveUsd: cg?.total_reserve_in_usd ?? null,
      lastTradeTimestamp: cg?.last_trade_timestamp ?? null,
      launchpadCompleted: isSol ? null : (cg?.launchpad_details?.completed ?? null),
      isHoneypot: false,
      gtScore: isSol ? 100 : null,
      gtVerified: isSol ? true : null,
      freezeAuthority: isSol ? "no" : null,
    }, paymentUsd);
    const stops = decimals === null ? Array.from(new Set([...ev.stops, "NO_PRICE"])) : ev.stops;
    const verdict = stops.length > 0 ? "stop" : ev.verdict;
    const reserveUsd = cg?.total_reserve_in_usd ? parseFloat(cg.total_reserve_in_usd) : 0;
    const slippageBps = reserveUsd >= LIQUID_RESERVE_USD ? SLIPPAGE_LIQUID_BPS : SLIPPAGE_THIN_BPS;
    items.push({
      mint: t.mint,
      symbol: t.symbol || cg?.symbol || t.mint.slice(0, 6),
      name: t.name || cg?.name || "Unknown token",
      logoUrl: cg?.image_url ?? null,
      decimals: decimals ?? 0,
      priceUsd,
      estimateAtomic: priceUsd && decimals !== null && verdict !== "stop"
        ? estimateInput(usdcTarget, priceUsd, decimals, slippageBps).toString() : null,
      verdict,
      stops,
      cautions: ev.cautions,
      reasons: [...stops, ...ev.cautions],
    });
  }

  // USDC first (no swap), then go, caution, stop; catalog order within a verdict.
  const rank = { go: 0, caution: 1, stop: 2 };
  const [usdc, ...rest] = items;
  rest.sort((x, y) => rank[x.verdict] - rank[y.verdict]);
  return [usdc, ...rest];
}

// ── Create Attempt (quote + build + simulate) ─────────────────────────────────

export type CreateAttemptResult = {
  attemptId: string;
  transactionBase64: string;
  quoteExpiresAt: number;
  display: {
    payAmount: string;
    payToken: string;
    merchantGets: string;
    rate: string;
    priceImpactPct: string;
  };
};

export async function createAttempt(opts: {
  paymentId: string;
  wallet: string;
  inputMint: string;
}): Promise<CreateAttemptResult> {
  validateWalletAddress(opts.wallet);
  if (!isAddress(opts.inputMint)) throw new Error("INVALID_MINT");

  const store = await getStore();
  const payment = await store.getPayment(opts.paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: opts.paymentId });
  if (Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");
  if (payment.status === "confirmed") throw new Error("ALREADY_PAID");

  // Check no in-flight attempt (a submitted attempt must resolve before another can start)
  for (const aid of payment.attempts) {
    const attempt = await store.getAttempt(aid);
    if (attempt?.status === "submitted") throw new Error("ATTEMPT_IN_FLIGHT");
  }

  // A new scan (other token or wallet, or the quote lapsed): cancel the unsigned attempt and go back to "created".
  // Cancelled attempts stay on the reference watch list (detectByReference), so a tx signed from the old quote
  // that still lands is found and credited instead of lost.
  if (payment.status === "awaiting_signature") {
    let allExpired = true;
    for (const aid of payment.attempts) {
      const prev = await store.getAttempt(aid);
      if (prev?.status === "awaiting_signature") {
        if (Date.now() <= prev.quoteExpiresAt) allExpired = false;
        prev.status = "cancelled";
        prev.updatedAt = Date.now();
        await store.setAttempt(prev);
      }
    }
    payment.status = transition(payment.status, allExpired ? "QUOTE_EXPIRED" : "QUOTE_REPLACED") as PaymentStatus;
    await store.setPayment(payment);
  }
  if (!canStartAttempt(payment.status)) throw new Error("ATTEMPT_IN_FLIGHT");

  const lock = await store.acquireLock(opts.paymentId);
  try {
    const rpc = getRpc();
    const usdcTargetAtomic = BigInt(payment.usdcTargetAtomic);
    const isDirectUsdc = opts.inputMint === env.USDC_MINT;
    const isNativeSol = opts.inputMint === WSOL_MINT;

    // Refresh rate if lock expired
    let usdcTarget = usdcTargetAtomic;
    let rateStr = payment.rate.fiatPerUsdc;
    if (Date.now() > payment.priceLockedUntil) {
      const freshRate = await getFiatRate(payment.fiatCurrency);
      const freshTarget = fiatToUsdcAtomic(
        new Decimal(payment.fiatAmount),
        freshRate.fiatPerUsdc
      );
      usdcTarget = freshTarget;
      rateStr = freshRate.fiatPerUsdc.toString();
      // Update payment with fresh rate
      const updatedPayment: Payment = {
        ...payment,
        usdcTargetAtomic: freshTarget.toString(),
        rate: {
          fiatPerUsdc: freshRate.fiatPerUsdc.toString(),
          source: "coingecko:/simple/price usd-coin",
          lastUpdatedAt: freshRate.lastUpdatedAt,
          fetchedAt: freshRate.fetchedAt,
        },
        priceLockedUntil: Date.now() + PRICE_LOCK_SECONDS * 1000,
      };
      await store.setPayment(updatedPayment);
    }

    // Get token info for the selected mint
    const paymentUsd = new Decimal(usdcTarget.toString()).div(1e6).toNumber();
    const [cgMultiResult, solLamports] = await Promise.all([
      isDirectUsdc ? Promise.resolve([]) : getTokensMulti([opts.inputMint]),
      getSolBalance(rpc, opts.wallet),
    ]);
    const cgData = cgMultiResult[0];

    // Pre-quote liquidity gate (skip for USDC direct)
    if (!isDirectUsdc) {
      const preEval = evaluateTokenPreQuote({
        priceUsd: cgData?.price_usd ?? null,
        totalReserveUsd: cgData?.total_reserve_in_usd ?? null,
        lastTradeTimestamp: cgData?.last_trade_timestamp ?? null,
        launchpadCompleted: cgData?.launchpad_details?.completed ?? null,
        isHoneypot: false,
        gtScore: null,
        gtVerified: null,
        freezeAuthority: null,
      }, paymentUsd);
      if (preEval.verdict === "stop") {
        throw Object.assign(new Error("TOKEN_STOP"), { stops: preEval.stops });
      }
    }

    // Get token accounts for balance check
    const tokenAccounts = await getTokenAccounts(rpc, opts.wallet);
    const tokenAccount = isNativeSol
      ? { amountAtomic: spendableSol(solLamports), decimals: 9 }
      : tokenAccounts.find((a) => a.mint === opts.inputMint);

    if (!tokenAccount) throw new Error("TOKEN_NOT_IN_WALLET");

    // Determine slippage
    const reserveUsd = cgData?.total_reserve_in_usd ? parseFloat(cgData.total_reserve_in_usd) : 0;
    const slippageBps = reserveUsd >= LIQUID_RESERVE_USD ? SLIPPAGE_LIQUID_BPS : SLIPPAGE_THIN_BPS;

    let jupBuild = null;
    let inAmountAtomic = 0n;
    let cgPriceUsd = "0";
    let priceImpactPct = "0";
    let minOutAtomic = usdcTarget;
    let quoteOutAtomic = usdcTarget;

    if (!isDirectUsdc) {
      // Size input using CoinGecko price
      const prices = await getTokenPrices([opts.inputMint]);
      cgPriceUsd = prices[opts.inputMint] ?? cgData?.price_usd ?? "0";
      if (!cgPriceUsd || cgPriceUsd === "0") throw new Error("NO_PRICE");

      const bufferBps = BigInt(slippageBps + 30);
      const dec = tokenAccount.decimals;
      const cgScaled = toScaledBigint(new Decimal(cgPriceUsd), 6);
      let x = ceilDiv(
        usdcTarget * BigInt(10 ** dec) * (10_000n + bufferBps),
        cgScaled * 10_000n
      );

      // Sizing loop — converge on an input that gives minOut >= usdcTarget
      const maxBytes = JUPITER_MAX_BYTES_INITIAL;
      for (let i = 0; i < 4; i++) {
        if (x > tokenAccount.amountAtomic) {
          throw Object.assign(new Error("NOT_ENOUGH_BALANCE"), {
            needAtomic: x.toString(),
            haveAtomic: tokenAccount.amountAtomic.toString(),
          });
        }
        jupBuild = await jupiterBuild({
          inputMint: opts.inputMint,
          outputMint: env.USDC_MINT,
          amount: x.toString(),
          taker: opts.wallet,
          slippageBps,
          maxBytes,
        });
        minOutAtomic = BigInt(jupBuild.otherAmountThreshold);
        quoteOutAtomic = BigInt(jupBuild.outAmount);
        if (minOutAtomic >= usdcTarget) break;
        x = ceilDiv(x * usdcTarget * 10_050n, minOutAtomic * 10_000n);
      }

      if (minOutAtomic < usdcTarget) throw new Error("PRICE_MOVING");
      inAmountAtomic = x;
      priceImpactPct = jupBuild!.priceImpactPct;

      // Post-quote liquidity gate (L5 + L6)
      const quoteEval = evaluateQuote({
        priceImpactPct,
        inAmountAtomic,
        inDecimals: dec,
        cgPriceUsd,
        usdcTargetAtomic: usdcTarget,
      });
      if (quoteEval.stops.length > 0) {
        throw Object.assign(new Error("TOKEN_STOP"), { stops: quoteEval.stops });
      }

      // Balance check
      const balanceStops = evaluateBalance(
        inAmountAtomic,
        tokenAccount.amountAtomic,
        solLamports,
        FEE_RESERVE_LAMPORTS,
        isNativeSol,
      );
      if (balanceStops.length > 0) {
        throw Object.assign(new Error(balanceStops[0]), { stops: balanceStops });
      }
    } else {
      // Direct USDC
      inAmountAtomic = usdcTarget;
      if (tokenAccount.amountAtomic < usdcTarget) {
        throw Object.assign(new Error("NOT_ENOUGH_BALANCE"), {
          needAtomic: usdcTarget.toString(),
          haveAtomic: tokenAccount.amountAtomic.toString(),
        });
      }
    }

    // Generate reference address (random keypair, public key only)
    // Only the public key is kept: a CryptoKey must be converted with getAddressFromPublicKey (its toString() is not an address).
    const { generateKeyPair, getAddressFromPublicKey } = await import("@solana/kit");
    const refKp = await generateKeyPair();
    const referenceAddress = await getAddressFromPublicKey(refKp.publicKey);

    const attemptId = nanoid(22);
    const memo = `anypay:${payment.id}:${attemptId}`;

    // Build transaction with CU 1_400_000 for first simulation
    const [merchantUsdcAta] = await findAssociatedTokenPda({
      owner: address(env.MERCHANT_WALLET),
      mint: address(env.USDC_MINT),
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });

    // Get pre-simulation merchant balance
    const { value: preBalVal } = await rpc.getTokenAccountBalance(merchantUsdcAta, { commitment: "confirmed" }).send();
    const preAmount = BigInt(preBalVal.amount);

    let result = await buildPaymentTx({
      rpc,
      shopper: address(opts.wallet),
      merchant: address(env.MERCHANT_WALLET),
      usdcMint: address(env.USDC_MINT),
      usdcTargetAtomic: usdcTarget,
      reference: address(referenceAddress),
      memo,
      build: jupBuild,
      computeUnitLimit: 1_400_000,
    });

    // Check size — rebuild with lower maxBytes if needed
    if (result.sizeBytes > MAX_TX_BYTES && jupBuild) {
      const overflow = result.sizeBytes - MAX_TX_BYTES;
      const newMaxBytes = JUPITER_MAX_BYTES_INITIAL - overflow;
      jupBuild = await jupiterBuild({
        inputMint: opts.inputMint,
        outputMint: env.USDC_MINT,
        amount: inAmountAtomic.toString(),
        taker: opts.wallet,
        slippageBps,
        maxBytes: newMaxBytes,
      });
      result = await buildPaymentTx({
        rpc,
        shopper: address(opts.wallet),
        merchant: address(env.MERCHANT_WALLET),
        usdcMint: address(env.USDC_MINT),
        usdcTargetAtomic: usdcTarget,
        reference: address(referenceAddress),
        memo,
        build: jupBuild,
        computeUnitLimit: 1_400_000,
      });
    }

    // Inspect unsigned tx
    await inspectTx(rpc, result.tx, {
      shopper: address(opts.wallet),
      merchantUsdcAta: result.merchantUsdcAta,
      usdcMint: address(env.USDC_MINT),
      usdcTargetAtomic: usdcTarget,
      reference: address(referenceAddress),
      memo,
      jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
      plan: isDirectUsdc ? "direct" : "A",
    } satisfies InspectExpect);

    // Pre-sign simulation
    const simResult = await simulateForMerchantDelta(
      rpc,
      result.wireBase64 as Parameters<typeof simulateForMerchantDelta>[1],
      result.merchantUsdcAta,
      preAmount,
      false,
    );
    if (!simResult.ok) {
      throw Object.assign(new Error("SIMULATION_FAILED"), { err: simResult.err, logs: simResult.logs });
    }
    if (simResult.delta < usdcTarget) {
      throw Object.assign(new Error("SIMULATION_DELTA_SHORT"), {
        expected: usdcTarget.toString(),
        got: simResult.delta.toString(),
      });
    }

    // Size CU limit from simulation
    const cuLimit = simResult.unitsConsumed
      ? Math.min(Math.ceil(Number(simResult.unitsConsumed) * 1.2), 1_400_000)
      : 1_400_000;

    // Rebuild with correct CU limit
    const finalResult = await buildPaymentTx({
      rpc,
      shopper: address(opts.wallet),
      merchant: address(env.MERCHANT_WALLET),
      usdcMint: address(env.USDC_MINT),
      usdcTargetAtomic: usdcTarget,
      reference: address(referenceAddress),
      memo,
      build: jupBuild,
      computeUnitLimit: cuLimit,
    });

    // Compute message hash
    const msgBytes = finalResult.tx.messageBytes;
    const messageSha256 = createHash("sha256").update(Uint8Array.from(msgBytes)).digest("hex");
    const quoteExpiresAt = Date.now() + QUOTE_TTL_SECONDS * 1000;

    // Persist attempt
    const attempt: Attempt = {
      id: attemptId,
      paymentId: payment.id,
      wallet: opts.wallet,
      inputMint: opts.inputMint,
      inputDecimals: tokenAccount.decimals,
      inputSymbol: isDirectUsdc ? "USDC" : isNativeSol ? "SOL" : (cgData?.symbol ?? opts.inputMint.slice(0, 6)),
      usdcTargetAtomic: usdcTarget.toString(),
      path: isDirectUsdc ? "direct-usdc" : "swap",
      inAmountAtomic: inAmountAtomic.toString(),
      quoteOutAtomic: quoteOutAtomic.toString(),
      minOutAtomic: minOutAtomic.toString(),
      priceImpactPct,
      slippageBps,
      cgPriceUsd,
      cgReserveUsd: cgData?.total_reserve_in_usd ?? "0",
      verdict: "go",
      referenceAddress,
      memo,
      messageSha256,
      unsignedTxBase64: finalResult.wireBase64,
      lastValidBlockHeight: finalResult.lastValidBlockHeight.toString(),
      quoteExpiresAt,
      status: "awaiting_signature",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await store.setAttempt(attempt);

    // Update payment
    const updatedPayment = await store.getPayment(payment.id);
    if (updatedPayment) {
      updatedPayment.attempts.push(attemptId);
      // created|failed -> quoting -> liquidity_check -> awaiting_signature (quote, liquidity gate and simulation all passed)
      let s: PaymentStatus = transition(updatedPayment.status, "START_ATTEMPT");
      s = transition(s, "QUOTE_OK");
      s = transition(s, "LIQ_PASS");
      updatedPayment.status = s;
      await store.setPayment(updatedPayment);
    }

    return {
      attemptId,
      transactionBase64: finalResult.wireBase64,
      quoteExpiresAt,
      display: {
        payAmount: inAmountAtomic.toString(),
        payToken: isDirectUsdc ? "USDC" : isNativeSol ? "SOL" : (cgData?.symbol ?? opts.inputMint.slice(0, 6)),
        merchantGets: usdcTarget.toString(),
        rate: rateStr,
        priceImpactPct,
      },
    };
  } finally {
    await lock();
  }
}

// ── Solana Pay transaction request (scan to pay, no wallet connection) ───────

/** Attempts whose reference we keep watching: unsigned, or replaced by a newer scan, within this window. */
export const DETECT_WINDOW_MS = 10 * 60_000;
const DETECT_MAX_ATTEMPTS = 5;
const DETECT_SIG_LIMIT = 10;

export type TransactionRequestResult = { attemptId: string; transaction: string; message: string; reused: boolean };

function formatFiat(amount: string, currency: string): string {
  try {
    return new Intl.NumberFormat("en-NG", { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 2 })
      .format(parseFloat(amount));
  } catch {
    return `${amount} ${currency.toUpperCase()}`;
  }
}

function walletMessage(payment: Payment, attempt: Pick<Attempt, "inAmountAtomic" | "inputDecimals" | "inputSymbol">): string {
  const pay = formatUnits(BigInt(attempt.inAmountAtomic), attempt.inputDecimals, 6);
  return `Pay ${formatFiat(payment.fiatAmount, payment.fiatCurrency)} to ${env.MERCHANT_NAME} with ${pay} ${attempt.inputSymbol ?? ""}`.trim();
}

/**
 * POST handler body for /api/solana-pay/[paymentId]?token=<mint>.
 * The wallet sends only the shopper's public key. We build the same swap-and-pay tx as before (quote, liquidity gate,
 * inspectTx, simulation) and return it unsigned; the wallet shows it, the shopper signs once, the wallet submits it.
 *
 * Re-scan safety:
 * - same wallet + same token while the quote is still valid: the stored tx is returned again (no second quote);
 * - otherwise a new attempt replaces the unsigned one (createAttempt cancels it; its reference stays watched);
 * - before building anything, earlier references are checked on chain, so a scan after a landed payment never
 *   produces a second payment (ALREADY_PAID / ATTEMPT_IN_FLIGHT).
 */
export async function transactionRequest(opts: { paymentId: string; account: string; inputMint: string }): Promise<TransactionRequestResult> {
  validateWalletAddress(opts.account);
  if (!isAddress(opts.inputMint)) throw new Error("INVALID_MINT");
  const store = await getStore();
  let payment = await store.getPayment(opts.paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: opts.paymentId });
  if (payment.status === "confirmed") throw new Error("ALREADY_PAID");

  await detectByReference(payment.id);
  payment = (await store.getPayment(opts.paymentId))!;
  if (payment.status === "confirmed") throw new Error("ALREADY_PAID");
  if (payment.status === "submitted") throw new Error("ATTEMPT_IN_FLIGHT");
  if (payment.status === "expired" || Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");

  if (payment.status === "awaiting_signature") {
    for (const aid of [...payment.attempts].reverse()) {
      const a = await store.getAttempt(aid);
      if (a?.status !== "awaiting_signature") continue;
      if (a.wallet === opts.account && a.inputMint === opts.inputMint && Date.now() <= a.quoteExpiresAt) {
        return { attemptId: a.id, transaction: a.unsignedTxBase64, message: walletMessage(payment, a), reused: true };
      }
      break;
    }
  }

  const r = await createAttempt({ paymentId: opts.paymentId, wallet: opts.account, inputMint: opts.inputMint });
  const attempt = (await store.getAttempt(r.attemptId))!;
  return { attemptId: r.attemptId, transaction: r.transactionBase64, message: walletMessage(payment, attempt), reused: false };
}

/**
 * The shopper's wallet submits the tx itself, so we find it by the attempt's reference key
 * (getSignaturesForAddress) and hand it to the normal submitted -> verify -> confirmed path.
 * Watches the newest unsigned or replaced attempts inside DETECT_WINDOW_MS. A signature that verifies wins
 * over one that does not (someone can add a known reference to junk txs once the real one is public).
 * Returns true when the payment moved to submitted.
 */
export async function detectByReference(paymentId: string): Promise<boolean> {
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment || !["created", "awaiting_signature", "failed"].includes(payment.status)) return false;

  const candidates: Attempt[] = [];
  for (const aid of [...payment.attempts].reverse()) {
    const a = await store.getAttempt(aid);
    if (!a || Date.now() - a.createdAt > DETECT_WINDOW_MS) continue;
    if (a.status === "awaiting_signature" || a.status === "cancelled") candidates.push(a);
    if (candidates.length >= DETECT_MAX_ATTEMPTS) break;
  }
  if (candidates.length === 0) return false;

  const rpc = getRpc();
  for (const cand of candidates) {
    const sigs = await rpc.getSignaturesForAddress(address(cand.referenceAddress), { limit: DETECT_SIG_LIMIT, commitment: "confirmed" }).send();
    if (sigs.length === 0) continue;
    const oldestFirst = [...sigs].reverse();
    let chosen: string | undefined;
    for (const s of oldestFirst) {
      if (s.err !== null) continue;
      const v = await verifyPayment(rpc, s.signature, verifyExpect(payment, cand));
      if (v.ok) { chosen = s.signature; break; }
    }
    // A replaced quote only counts if its tx succeeded; a failed tx is reported only for the live quote.
    const fallback = oldestFirst.find((s) => s.err === null) ?? (cand.status === "awaiting_signature" ? oldestFirst[0] : undefined);
    chosen ??= fallback?.signature;
    if (!chosen) continue;

    const lock = await store.acquireLock(paymentId);
    try {
      const fresh = (await store.getPayment(paymentId))!;
      if (!["created", "awaiting_signature", "failed"].includes(fresh.status)) return false;
      for (const aid of fresh.attempts) {
        const other = await store.getAttempt(aid);
        if (other && other.id !== cand.id && other.status === "awaiting_signature") {
          other.status = "cancelled";
          other.updatedAt = Date.now();
          await store.setAttempt(other);
        }
      }
      cand.status = "submitted";
      cand.signature = chosen;
      cand.updatedAt = Date.now();
      fresh.status = transition(fresh.status, "REFERENCE_FOUND");
      await Promise.all([store.setAttempt(cand), store.setPayment(fresh)]);
    } finally {
      await lock();
    }
    return true;
  }
  return false;
}

function verifyExpect(payment: Payment, attempt: Attempt) {
  return {
    merchant: address(env.MERCHANT_WALLET),
    usdcMint: address(env.USDC_MINT),
    usdcTargetAtomic: BigInt(attempt.usdcTargetAtomic ?? payment.usdcTargetAtomic),
    reference: address(attempt.referenceAddress),
    memo: attempt.memo,
    exact: attempt.path === "direct-usdc",
  };
}

// ── Status / Confirm ──────────────────────────────────────────────────────────

export type PendingQuote = {
  attemptId: string;
  inputMint: string;
  symbol: string;
  decimals: number;
  payAmountAtomic: string;
  quoteExpiresAt: number;
};

export type PaymentStatusResult = {
  status: PaymentStatus;
  signature?: string;
  slot?: string;
  error?: { code: string; detail?: string };
  /** Set once a wallet has scanned and received a tx (awaiting_signature): what the wallet is showing. */
  pending?: PendingQuote;
};

async function failAttempt(paymentId: string, payment: Payment, attempt: Attempt, code: string) {
  const store = await getStore();
  const lock = await store.acquireLock(paymentId);
  try {
    payment.status = transition(payment.status, "TX_ERROR");
    attempt.status = "failed";
    attempt.error = { code };
    attempt.updatedAt = Date.now();
    await Promise.all([store.setPayment(payment), store.setAttempt(attempt)]);
  } finally {
    await lock();
  }
}

export async function getPaymentStatus(paymentId: string): Promise<PaymentStatusResult> {
  const store = await getStore();
  let payment = await store.getPayment(paymentId);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  if (payment.status === "confirmed") {
    return { status: "confirmed", signature: payment.paidSignature, slot: payment.paidSlot };
  }

  // The wallet submits on its own: look for the tx by reference before anything else (including TTL expiry,
  // so a payment that landed just before the link expired is still credited).
  if (await detectByReference(paymentId)) payment = (await store.getPayment(paymentId))!;

  if (Date.now() > payment.expiresAt && payment.status !== "submitted") {
    if (payment.status !== "expired") {
      payment.status = "expired";
      await store.setPayment(payment);
    }
    return { status: "expired" };
  }

  // Find the submitted attempt (loop: Array.find with an async callback is always truthy)
  let attempt: Attempt | null = null;
  for (const aid of [...payment.attempts].reverse()) {
    const a = await store.getAttempt(aid);
    if (a?.status === "submitted") { attempt = a; break; }
    if (payment.status === "awaiting_signature" && a?.status === "awaiting_signature") {
      return {
        status: payment.status,
        pending: {
          attemptId: a.id, inputMint: a.inputMint, symbol: a.inputSymbol ?? "", decimals: a.inputDecimals,
          payAmountAtomic: a.inAmountAtomic, quoteExpiresAt: a.quoteExpiresAt,
        },
      };
    }
  }
  if (!attempt?.signature) {
    if (payment.status === "failed") {
      const last = await store.getAttempt(payment.attempts[payment.attempts.length - 1] ?? "");
      return { status: "failed", error: last?.error };
    }
    return { status: payment.status };
  }

  const rpc = getRpc();
  const sig = attempt.signature as Signature;
  // History search: the tx was found by reference, so it has landed; it may be older than the recent status cache.
  const { value: statuses } = await rpc.getSignatureStatuses([sig], { searchTransactionHistory: true }).send();
  const status = statuses[0];

  if (status?.err) {
    await failAttempt(paymentId, payment, attempt, "TX_FAILED");
    return { status: "failed", error: { code: "TX_FAILED" } };
  }

  if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
    const verifyResult = await verifyPayment(rpc, sig, verifyExpect(payment, attempt));
    if (verifyResult.ok) {
      const lock = await store.acquireLock(paymentId);
      try {
        payment.status = transition(payment.status, "CONFIRMED_VERIFIED");
        payment.paidAttemptId = attempt.id;
        payment.paidSignature = attempt.signature;
        payment.paidSlot = verifyResult.slot.toString();
        payment.paidAt = Date.now();
        attempt.status = "confirmed";
        attempt.updatedAt = Date.now();
        await Promise.all([store.setPayment(payment), store.setAttempt(attempt)]);
      } finally {
        await lock();
      }
      return { status: "confirmed", signature: attempt.signature, slot: verifyResult.slot.toString() };
    }
    if (verifyResult.code !== "NOT_FOUND_YET") {
      await failAttempt(paymentId, payment, attempt, verifyResult.code);
      return { status: "failed", error: { code: verifyResult.code } };
    }
  }

  // Landed but not confirmed yet (or the RPC has not indexed it): keep polling.
  return { status: "submitted", signature: attempt.signature };
}
