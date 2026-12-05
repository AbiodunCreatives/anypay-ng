import "server-only";
import { nanoid } from "nanoid";
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import { address, isAddress, type Signature } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";

import { env } from "@/config/env";
import {
  PAYMENT_TTL_SECONDS, PRICE_LOCK_SECONDS, QUOTE_TTL_SECONDS,
  MAX_SLIPPAGE_BPS, SLIPPAGE_LIQUID_BPS, SLIPPAGE_THIN_BPS,
  LIQUID_RESERVE_USD, FEE_RESERVE_LAMPORTS, MAX_TX_BYTES,
  JUPITER_MAX_BYTES_INITIAL, WSOL_MINT,
} from "@/config/constants";
import { getStore } from "./store";
import { transition, canStartAttempt, type PaymentStatus } from "./stateMachine";
import type { Payment, Attempt, PublicPayment } from "./types";
import { validateFiatAmount, fiatToUsdcAtomic, isFiatAllowed } from "@/lib/money/fiat";
import { ceilDiv, toScaledBigint } from "@/lib/money/units";
import { getFiatRate, getTokenPrices, getTokensMulti } from "@/lib/coingecko/client";
import { getSupportedCurrencies } from "@/lib/coingecko/client";
import { jupiterBuild } from "@/lib/jupiter/client";
import { getRpc } from "@/lib/solana/rpc";
import { getSolBalance, getTokenAccounts, spendableSol, validateWalletAddress } from "@/lib/solana/balances";
import { buildPaymentTx } from "@/lib/solana/buildPaymentTx";
import { simulateForMerchantDelta, checkSignedTx, send } from "@/lib/solana/simulateAndSubmit";
import { inspectTx, type InspectExpect } from "@/lib/solana/inspectTx";
import { verifyPayment } from "@/lib/solana/verify";
import { evaluateTokenPreQuote, evaluateQuote, evaluateBalance } from "@/lib/liquidity/rules";
import { JUPITER_PROGRAM_ADDRESS } from "@/config/programs";

// ── Create Payment ────────────────────────────────────────────────────────────

export async function createPayment(opts: {
  fiatCurrency: string;
  fiatAmount: string;
  idempotencyKey: string;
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
  const supported = await getSupportedCurrencies();
  if (!supported.includes(fiat)) throw Object.assign(new Error("CURRENCY_NOT_SUPPORTED"), { currency: fiat });

  // Validate amount
  const amountResult = validateFiatAmount(opts.fiatAmount, fiat);
  if (!amountResult.ok) throw Object.assign(new Error(amountResult.code), { detail: amountResult.detail });

  // Get live fiat rate
  const rate = await getFiatRate(fiat);

  // Compute USDC target (rounded up)
  const usdcTargetAtomic = fiatToUsdcAtomic(amountResult.amount, rate.fiatPerUsdc);

  // Check merchant USDC ATA exists
  const rpc = getRpc();
  const [merchantUsdcAta] = await findAssociatedTokenPda({
    owner: address(env.MERCHANT_WALLET),
    mint: address(env.USDC_MINT),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  try {
    const ataInfo = await rpc.getAccountInfo(merchantUsdcAta, { commitment: "confirmed", encoding: "base64" }).send();
    if (ataInfo.value === null) {
      throw new Error("MERCHANT_NOT_READY");
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "MERCHANT_NOT_READY") throw e;
    console.error("[MERCHANT_NOT_READY] ATA check failed:", msg);
    throw new Error("MERCHANT_NOT_READY");
  }

  const now = Date.now();
  const payment: Payment = {
    id: nanoid(22),
    merchantWallet: env.MERCHANT_WALLET,
    fiatCurrency: fiat,
    fiatAmount: opts.fiatAmount,
    usdcMint: env.USDC_MINT,
    usdcTargetAtomic: usdcTargetAtomic.toString(),
    rate: {
      fiatPerUsdc: rate.fiatPerUsdc.toString(),
      source: "coingecko:/simple/price usd-coin",
      lastUpdatedAt: rate.lastUpdatedAt,
      fetchedAt: rate.fetchedAt,
    },
    status: "created",
    createdAt: now,
    priceLockedUntil: now + PRICE_LOCK_SECONDS * 1000,
    expiresAt: now + PAYMENT_TTL_SECONDS * 1000,
    idempotencyKey: opts.idempotencyKey,
    attempts: [],
  };

  await store.setPayment(payment);
  return payment;
}

// ── Get Public Payment View ───────────────────────────────────────────────────

export function toPublicPayment(payment: Payment): PublicPayment {
  return {
    id: payment.id,
    merchantName: env.MERCHANT_NAME,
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

// ── Token Discovery ───────────────────────────────────────────────────────────

export type TokenListItem = {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  decimals: number;
  balanceAtomic: string;
  valueUsd: string | null;
  verdict: "go" | "caution" | "stop";
  stops: string[];
  cautions: string[];
  reasons: string[];
};

export async function getTokenList(paymentId: string, wallet: string): Promise<TokenListItem[]> {
  validateWalletAddress(wallet);
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: paymentId });
  if (Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");

  const paymentUsd = new Decimal(payment.usdcTargetAtomic).div(1e6).toNumber();
  const rpc = getRpc();

  // RPC truth for balances
  const [solLamports, tokenAccounts] = await Promise.all([
    getSolBalance(rpc, wallet),
    getTokenAccounts(rpc, wallet),
  ]);

  // CoinGecko prices for all mints
  // Native SOL is priced through the wrapped-SOL mint, which is not a token account, so always query it too.
  const mints = Array.from(new Set([WSOL_MINT, ...tokenAccounts.map((a) => a.mint)]));
  const [cgPrices, cgMulti] = await Promise.all([
    getTokenPrices(mints).catch(() => ({} as Record<string, string | null>)),
    getTokensMulti(mints).catch(() => [] as Awaited<ReturnType<typeof getTokensMulti>>),
  ]);

  const cgMultiByAddr = new Map(cgMulti.map((t) => [t.address, t]));

  const items: TokenListItem[] = [];

  // Add native SOL (always first if held)
  const spendable = spendableSol(solLamports);
  const solCgData = cgMultiByAddr.get(WSOL_MINT) ?? cgPrices[WSOL_MINT];
  const solPriceUsd = typeof solCgData === "string" ? solCgData : (cgMultiByAddr.get(WSOL_MINT)?.price_usd ?? null);
  const solEval = evaluateTokenPreQuote({
    priceUsd: solPriceUsd,
    totalReserveUsd: cgMultiByAddr.get(WSOL_MINT)?.total_reserve_in_usd ?? null,
    lastTradeTimestamp: cgMultiByAddr.get(WSOL_MINT)?.last_trade_timestamp ?? null,
    launchpadCompleted: null,
    isHoneypot: false,
    gtScore: 100,
    gtVerified: true,
    freezeAuthority: "no",
  }, paymentUsd);
  items.push({
    mint: WSOL_MINT,
    symbol: "SOL",
    name: "Solana",
    logoUrl: null,
    decimals: 9,
    balanceAtomic: spendable.toString(),
    valueUsd: solPriceUsd && spendable > 0n
      ? new Decimal(spendable.toString()).div(1e9).mul(solPriceUsd).toFixed(2)
      : null,
    verdict: solEval.verdict,
    stops: solEval.stops,
    cautions: solEval.cautions,
    reasons: [...solEval.stops, ...solEval.cautions],
  });

  // USDC goes first in non-SOL tokens (direct-USDC path, no swap)
  const usdcAccount = tokenAccounts.find((a) => a.mint === env.USDC_MINT);
  if (usdcAccount) {
    items.unshift({
      mint: env.USDC_MINT,
      symbol: "USDC",
      name: "USD Coin",
      logoUrl: null,
      decimals: 6,
      balanceAtomic: usdcAccount.amountAtomic.toString(),
      valueUsd: new Decimal(usdcAccount.amountAtomic.toString()).div(1e6).toFixed(2),
      verdict: usdcAccount.amountAtomic >= BigInt(payment.usdcTargetAtomic) ? "go" : "stop",
      stops: usdcAccount.amountAtomic >= BigInt(payment.usdcTargetAtomic) ? [] : ["NOT_ENOUGH_BALANCE"],
      cautions: [],
      reasons: usdcAccount.amountAtomic >= BigInt(payment.usdcTargetAtomic) ? [] : ["NOT_ENOUGH_BALANCE"],
    });
  }

  // Other tokens
  for (const acct of tokenAccounts) {
    if (acct.mint === env.USDC_MINT) continue; // already added
    const cgData = cgMultiByAddr.get(acct.mint);
    const priceUsd = cgData?.price_usd ?? cgPrices[acct.mint] ?? null;
    const eval_ = evaluateTokenPreQuote({
      priceUsd,
      totalReserveUsd: cgData?.total_reserve_in_usd ?? null,
      lastTradeTimestamp: cgData?.last_trade_timestamp ?? null,
      launchpadCompleted: cgData?.launchpad_details?.completed ?? null,
      isHoneypot: false,
      gtScore: null,
      gtVerified: null,
      freezeAuthority: null,
    }, paymentUsd);

    items.push({
      mint: acct.mint,
      symbol: cgData?.symbol ?? acct.mint.slice(0, 6),
      name: cgData?.name ?? "Unknown Token",
      logoUrl: cgData?.image_url ?? null,
      decimals: acct.decimals,
      balanceAtomic: acct.amountAtomic.toString(),
      valueUsd: priceUsd && acct.amountAtomic > 0n
        ? new Decimal(acct.amountAtomic.toString()).div(new Decimal(10).pow(acct.decimals)).mul(priceUsd).toFixed(2)
        : null,
      verdict: eval_.verdict,
      stops: eval_.stops,
      cautions: eval_.cautions,
      reasons: [...eval_.stops, ...eval_.cautions],
    });
  }

  // Sort: go first by value, then caution, then stop
  const rank = { go: 0, caution: 1, stop: 2 };
  items.sort((a, b) => {
    const vr = rank[a.verdict] - rank[b.verdict];
    if (vr !== 0) return vr;
    return parseFloat(b.valueUsd ?? "0") - parseFloat(a.valueUsd ?? "0");
  });

  return items;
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

  // The shopper changed token or let the quote lapse: cancel the unsigned attempt and go back to "created".
  if (payment.status === "awaiting_signature") {
    for (const aid of payment.attempts) {
      const prev = await store.getAttempt(aid);
      if (prev?.status === "awaiting_signature") {
        prev.status = "cancelled";
        prev.updatedAt = Date.now();
        await store.setAttempt(prev);
      }
    }
    payment.status = transition(payment.status, "USER_REJECTED") as PaymentStatus;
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
        payToken: cgData?.symbol ?? "SOL",
        merchantGets: usdcTarget.toString(),
        rate: rateStr,
        priceImpactPct,
      },
    };
  } finally {
    await lock();
  }
}

// ── Submit Signed Transaction ─────────────────────────────────────────────────

export async function submitAttempt(opts: {
  paymentId: string;
  attemptId: string;
  signedTransactionBase64: string;
}): Promise<{ status: string; signature: string }> {
  const store = await getStore();
  const [payment, attempt] = await Promise.all([
    store.getPayment(opts.paymentId),
    store.getAttempt(opts.attemptId),
  ]);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  if (!attempt) throw new Error("ATTEMPT_NOT_FOUND");
  if (payment.status === "confirmed") throw new Error("ALREADY_PAID");
  // Double submit of the exact same signed bytes is idempotent: same signature, nothing re-sent.
  if (attempt.status === "submitted" && attempt.signedTxBase64 === opts.signedTransactionBase64 && attempt.signature) {
    return { status: "submitted", signature: attempt.signature };
  }
  if (attempt.status !== "awaiting_signature") throw new Error("WRONG_ATTEMPT_STATUS");
  if (Date.now() > attempt.quoteExpiresAt) throw new Error("QUOTE_EXPIRED");
  if (Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");

  const lock = await store.acquireLock(opts.paymentId);
  try {
    const rpc = getRpc();

    // Validate signed tx: message hash, signature, no extra signers
    const { tx, signature } = await checkSignedTx(
      opts.signedTransactionBase64,
      attempt.messageSha256,
      attempt.wallet as Parameters<typeof checkSignedTx>[2],
    );

    // Re-inspect
    const [merchantUsdcAta] = await findAssociatedTokenPda({
      owner: address(env.MERCHANT_WALLET),
      mint: address(env.USDC_MINT),
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    await inspectTx(rpc, tx, {
      shopper: address(attempt.wallet),
      merchantUsdcAta,
      usdcMint: address(env.USDC_MINT),
      usdcTargetAtomic: BigInt(payment.usdcTargetAtomic),
      reference: address(attempt.referenceAddress),
      memo: attempt.memo,
      jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
      plan: attempt.path === "direct-usdc" ? "direct" : "A",
    } satisfies InspectExpect);

    // Post-sign simulation with sigVerify:true
    const { value: preBalVal } = await rpc.getTokenAccountBalance(merchantUsdcAta, { commitment: "confirmed" }).send();
    const preAmount = BigInt(preBalVal.amount);
    const signedWire = opts.signedTransactionBase64 as Parameters<typeof simulateForMerchantDelta>[1];
    const simResult = await simulateForMerchantDelta(rpc, signedWire, merchantUsdcAta, preAmount, true);
    if (!simResult.ok) throw Object.assign(new Error("SIMULATION_FAILED_POST_SIGN"), { err: simResult.err });

    // Persist signed tx + signature BEFORE sending (crash safety)
    attempt.signedTxBase64 = opts.signedTransactionBase64;
    attempt.signature = signature as string;
    attempt.status = "submitted";
    attempt.updatedAt = Date.now();
    await store.setAttempt(attempt);

    // Update payment status
    payment.status = transition(payment.status, "SIGNED_SUBMIT") as PaymentStatus;
    await store.setPayment(payment);

    // Send
    await send(rpc, signedWire, true);

    return { status: "submitted", signature: signature as string };
  } finally {
    await lock();
  }
}

// ── Status / Confirm ──────────────────────────────────────────────────────────

export async function getPaymentStatus(paymentId: string): Promise<{
  status: PaymentStatus;
  signature?: string;
  slot?: string;
  error?: { code: string; detail?: string };
}> {
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");

  // Check TTL for non-submitted
  if (Date.now() > payment.expiresAt && payment.status !== "submitted" && payment.status !== "confirmed") {
    if (payment.status !== "expired") {
      payment.status = "expired";
      await store.setPayment(payment);
    }
    return { status: "expired" };
  }

  if (payment.status === "confirmed") {
    return { status: "confirmed", signature: payment.paidSignature, slot: payment.paidSlot };
  }

  // Find submitted attempt (must use a loop — Array.find with async callback is always truthy)
  let submittedAttemptId: string | undefined;
  for (const aid of [...payment.attempts].reverse()) {
    const a = await store.getAttempt(aid);
    if (a?.status === "submitted") { submittedAttemptId = aid; break; }
  }

  if (!submittedAttemptId) return { status: payment.status };
  const attempt = await store.getAttempt(submittedAttemptId);
  if (!attempt?.signature) return { status: payment.status };

  const rpc = getRpc();
  const sig = attempt.signature as Signature;

  // Check signature status
  const { value: statuses } = await rpc.getSignatureStatuses([sig], { searchTransactionHistory: false }).send();
  const status = statuses[0];

  if (status && !status.err && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
    // Verify on-chain
    const verifyResult = await verifyPayment(rpc, sig, {
      merchant: address(env.MERCHANT_WALLET),
      usdcMint: address(env.USDC_MINT),
      usdcTargetAtomic: BigInt(payment.usdcTargetAtomic),
      reference: address(attempt.referenceAddress),
      memo: attempt.memo,
      exact: attempt.path === "direct-usdc",
    });

    if (verifyResult.ok) {
      const lock = await store.acquireLock(paymentId);
      try {
        payment.status = "confirmed";
        payment.paidAttemptId = attempt.id;
        payment.paidSignature = attempt.signature;
        payment.paidSlot = verifyResult.slot.toString();
        attempt.status = "confirmed";
        attempt.updatedAt = Date.now();
        await Promise.all([store.setPayment(payment), store.setAttempt(attempt)]);
      } finally {
        await lock();
      }
      return { status: "confirmed", signature: attempt.signature, slot: verifyResult.slot.toString() };
    } else {
      const lock = await store.acquireLock(paymentId);
      try {
        payment.status = "failed";
        attempt.status = "failed";
        attempt.error = { code: verifyResult.code };
        attempt.updatedAt = Date.now();
        await Promise.all([store.setPayment(payment), store.setAttempt(attempt)]);
      } finally {
        await lock();
      }
      return { status: "failed", error: { code: verifyResult.code } };
    }
  }

  if (status?.err) {
    const lock = await store.acquireLock(paymentId);
    try {
      payment.status = "failed";
      attempt.status = "failed";
      attempt.error = { code: "TX_FAILED" };
      attempt.updatedAt = Date.now();
      await Promise.all([store.setPayment(payment), store.setAttempt(attempt)]);
    } finally {
      await lock();
    }
    return { status: "failed", error: { code: "TX_FAILED" } };
  }

  // Not landed yet — check if blockhash expired
  if (!status) {
    const blockHeight = await rpc.getBlockHeight({ commitment: "confirmed" }).send();
    if (blockHeight > BigInt(attempt.lastValidBlockHeight)) {
      const lock = await store.acquireLock(paymentId);
      try {
        payment.status = "failed";
        attempt.status = "failed";
        attempt.error = { code: "BLOCKHASH_EXPIRED" };
        attempt.updatedAt = Date.now();
        await Promise.all([store.setPayment(payment), store.setAttempt(attempt)]);
      } finally {
        await lock();
      }
      return { status: "failed", error: { code: "BLOCKHASH_EXPIRED" } };
    }
    // Rebroadcast
    if (attempt.signedTxBase64) {
      await send(rpc, attempt.signedTxBase64 as Parameters<typeof send>[1], false).catch(() => {});
    }
  }

  return { status: "submitted", signature: attempt.signature };
}
