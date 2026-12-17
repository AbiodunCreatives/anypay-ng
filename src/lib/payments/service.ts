import "server-only";
import { nanoid } from "nanoid";
import Decimal from "decimal.js";

import { env } from "@/config/env";
import { PAYMENT_TTL_SECONDS } from "@/config/constants";
import { getStore } from "./store";
import { transition, isTerminal, type PaymentStatus } from "./stateMachine";
import type { Payment, PublicPayment, PublicOrder, PajOrderRecord, PayoutStatus } from "./types";
import { validateFiatAmount, isFiatAllowed } from "@/lib/money/fiat";
import { getPayouts, isDemoPayouts } from "@/lib/payouts";
import * as paj from "@/lib/paj/client";

// Demo rate when DEMO_PRICING=1
const DEMO_NGN_PER_USDC = 1650;

// ── Create Payment ────────────────────────────────────────────────────────────

export async function createPayment(opts: {
  fiatCurrency: string;
  fiatAmount: string;
  idempotencyKey: string;
  merchantId?: string;
  note?: string;
  merchantName?: string;
  bankName?: string;
  accountLast4?: string;
}): Promise<Payment> {
  const store = await getStore();

  // Idempotency
  const existing = await store.getByIdempotencyKey(opts.idempotencyKey);
  if (existing) {
    const sameBody = existing.fiatCurrency === opts.fiatCurrency.toLowerCase() && existing.fiatAmount === opts.fiatAmount;
    if (!sameBody) throw new Error("IDEMPOTENCY_KEY_REUSED");
    return existing;
  }

  const fiat = opts.fiatCurrency.toLowerCase();
  if (!isFiatAllowed(fiat)) throw Object.assign(new Error("CURRENCY_NOT_ALLOWED"), { currency: fiat });
  if (fiat !== "ngn") throw Object.assign(new Error("CURRENCY_NOT_SUPPORTED"), { currency: fiat });

  const amountResult = validateFiatAmount(opts.fiatAmount, fiat);
  if (!amountResult.ok) throw Object.assign(new Error(amountResult.code), { detail: amountResult.detail });

  const now = Date.now();
  let payment: Payment = {
    id: nanoid(22),
    fiatCurrency: fiat,
    fiatAmount: opts.fiatAmount,
    status: "created",
    createdAt: now,
    expiresAt: now + PAYMENT_TTL_SECONDS * 1000,
    idempotencyKey: opts.idempotencyKey,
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

// ── Public view ───────────────────────────────────────────────────────────────

export function toPublicPayment(payment: Payment, merchantName: string = env.MERCHANT_NAME, payoutsDemo = false): PublicPayment {
  const order = payment.pajOrder ? toPublicOrder(payment.pajOrder) : undefined;
  return {
    id: payment.id,
    merchantName,
    fiatCurrency: payment.fiatCurrency,
    fiatAmount: payment.fiatAmount,
    status: payment.status,
    expiresAt: payment.expiresAt,
    ...(payment.note ? { note: payment.note } : {}),
    ...(payment.paidAt ? { paidAt: payment.paidAt } : {}),
    ...(payment.merchantId ? { settlesToBank: true, payoutsDemo } : {}),
    ...(payment.rate ? { rate: { fiatPerUsdc: payment.rate.fiatPerUsdc, source: payment.rate.source } } : {}),
    ...(order ? { order } : {}),
  };
}

function toPublicOrder(r: PajOrderRecord): PublicOrder {
  return {
    depositAddress: r.depositAddress,
    mint: r.mint,
    tokenAmount: r.tokenAmount,
    decimals: r.decimals,
    symbol: r.symbol,
    ...(r.logoUrl ? { logoUrl: r.logoUrl } : {}),
    status: r.status,
    bankName: r.bankName,
    accountLast4: r.accountLast4,
  };
}

// ── Token list (from PAJ) ─────────────────────────────────────────────────────

export type TokenListItem = {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  decimals: number;
};

export async function getCheckoutTokens(paymentId: string): Promise<TokenListItem[]> {
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: paymentId });
  if (Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");

  if (env.DEMO_PRICING === "1") {
    return [{
      mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      symbol: "USDC", name: "USD Coin", logoUrl: null, decimals: 6,
    }];
  }

  const tokens = await paj.getTokens("SOLANA");
  return tokens
    .filter((t) => t.decimals !== null)
    .map((t) => ({
      mint: t.address,
      symbol: t.symbol,
      name: t.name,
      logoUrl: t.logo,
      decimals: t.decimals!,
    }));
}

// ── Create PAJ offramp order for a chosen token ────────────────────────────────

export type CreateOrderResult = {
  depositAddress: string;
  tokenAmount: string;
  decimals: number;
  symbol: string;
  logoUrl?: string;
};

export async function createOrder(opts: {
  paymentId: string;
  mint: string;
}): Promise<CreateOrderResult> {
  const store = await getStore();
  const payment = await store.getPayment(opts.paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: opts.paymentId });
  if (Date.now() > payment.expiresAt) throw new Error("PAYMENT_EXPIRED");
  if (payment.status === "confirmed") throw new Error("ALREADY_PAID");
  if (isTerminal(payment.status)) throw new Error("PAYMENT_TERMINAL");

  if (!payment.merchantId) throw new Error("MERCHANT_REQUIRED");

  const merchantRecord = await store.getKV<import("@/lib/merchants/types").Merchant>(`merchant:${payment.merchantId}`);
  if (!merchantRecord?.bankCode || !merchantRecord.accountNumber) throw new Error("MERCHANT_NOT_READY");

  // Look up token metadata from PAJ (decimals, symbol, logo)
  let tokenMeta: paj.PajToken | null = null;
  if (env.DEMO_PRICING !== "1") {
    tokenMeta = await paj.getToken(opts.mint, "SOLANA");
    if (!tokenMeta) throw new Error("TOKEN_NOT_SUPPORTED");
  }

  const payouts = getPayouts();

  // Fetch live rate for display (best effort — the actual payout rate is PAJ's rate at settlement)
  let fiatPerUsdc = String(DEMO_NGN_PER_USDC);
  let rateSource: Payment["rate"] extends { source: infer S } | undefined ? S : never = "demo:fixed-rate";
  if (env.DEMO_PRICING !== "1") {
    try {
      const rates = await paj.getRates("NGN");
      fiatPerUsdc = String(rates.offRampRate.rate);
      rateSource = "paj:/pub/v2/rate";
    } catch { /* non-fatal: use demo rate */ }
  }

  // Create the PAJ offramp order
  const order = await payouts.createOfframpOrder({
    referenceId: payment.id,
    bankCode: merchantRecord.bankCode,
    accountNumber: merchantRecord.accountNumber,
    fiatAmount: payment.fiatAmount,
    mint: opts.mint,
    narration: `Rempa ${payment.id.slice(0, 8)}`,
  });

  const now = Date.now();
  const pajOrder: PajOrderRecord = {
    orderId: order.orderId,
    depositAddress: order.depositAddress,
    mint: opts.mint,
    tokenAmount: order.tokenAmount,
    decimals: tokenMeta?.decimals ?? 6,
    symbol: tokenMeta?.symbol ?? "TOKEN",
    ...(tokenMeta?.logo ? { logoUrl: tokenMeta.logo } : {}),
    fiatAmount: payment.fiatAmount,
    status: order.status,
    bankName: merchantRecord.bankName ?? "Bank",
    accountLast4: merchantRecord.accountNumber.slice(-4),
    accountName: order.accountName,
    createdAt: now,
    updatedAt: now,
  };

  const updated: Payment = {
    ...payment,
    status: transition(payment.status, "ORDER_CREATED") as PaymentStatus,
    pajOrder,
    rate: { fiatPerUsdc, source: rateSource, fetchedAt: now },
  };
  await store.setPayment(updated);

  return {
    depositAddress: order.depositAddress,
    tokenAmount: order.tokenAmount,
    decimals: pajOrder.decimals,
    symbol: pajOrder.symbol,
    ...(pajOrder.logoUrl ? { logoUrl: pajOrder.logoUrl } : {}),
  };
}

// ── Status ────────────────────────────────────────────────────────────────────

export async function getPaymentStatus(paymentId: string): Promise<{
  status: string;
  order?: PublicOrder;
  error?: { code: string };
}> {
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");

  // TTL expiry
  if (!isTerminal(payment.status) && Date.now() > payment.expiresAt) {
    const expired = { ...payment, status: transition(payment.status, "TTL_PASSED") as PaymentStatus };
    await store.setPayment(expired);
    return { status: "expired" };
  }

  const order = payment.pajOrder ? toPublicOrder(payment.pajOrder) : undefined;
  return { status: payment.status, ...(order ? { order } : {}) };
}

// ── Handle PAJ webhook ────────────────────────────────────────────────────────

export async function handlePajWebhook(opts: {
  orderId: string;
  referenceId?: string;
  newStatus: PayoutStatus;
}): Promise<void> {
  const store = await getStore();

  // Find payment by referenceId (our payment.id) or by orderId stored in pajOrder
  let payment: Payment | null = null;
  if (opts.referenceId) {
    payment = await store.getPayment(opts.referenceId);
  }
  if (!payment && opts.orderId) {
    // Fallback: scan by orderId is not ideal but works for small stores
    // In Redis, a secondary index would be better; for now referenceId should always match
    payment = null;
  }
  if (!payment) return; // unknown payment — ignore

  if (isTerminal(payment.status)) return; // already done

  const pajEvent = opts.newStatus === "COMPLETED"
    ? "PAJ_COMPLETED" as const
    : opts.newStatus === "ERROR"
      ? "PAJ_ERROR" as const
      : null;

  if (!pajEvent) {
    // INIT / PROCESSING: update order status only
    if (payment.pajOrder) {
      const updated: Payment = {
        ...payment,
        pajOrder: { ...payment.pajOrder, status: opts.newStatus, updatedAt: Date.now() },
      };
      await store.setPayment(updated);
    }
    return;
  }

  const nextStatus = transition(payment.status, pajEvent) as PaymentStatus;
  const now = Date.now();
  const updated: Payment = {
    ...payment,
    status: nextStatus,
    ...(nextStatus === "confirmed" ? { paidAt: now } : {}),
    ...(payment.pajOrder
      ? { pajOrder: { ...payment.pajOrder, status: opts.newStatus, updatedAt: now } }
      : {}),
  };
  await store.setPayment(updated);
}
