import { createHmac, timingSafeEqual } from "node:crypto";
import type { Payment, PayoutRecord } from "@/lib/payments/types";

/** Secret used to sign demo session and payment tokens. Falls back to the admin token. */
export function demoSecret(): string {
  return process.env.DEMO_HMAC_SECRET || process.env.MERCHANT_ADMIN_TOKEN || "demo-hmac-fallback-not-for-production";
}

export function isHostedDemo(): boolean {
  return process.env.DEMO_AUTH === "1";
}

export function signPayload(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", demoSecret()).update(body).digest("base64url").slice(0, 22);
  return `d.${body}.${sig}`;
}

export function verifyPayload<T>(token: string): T | null {
  const m = /^d\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  const expect = createHmac("sha256", demoSecret()).update(m[1]).digest("base64url").slice(0, 22);
  try {
    if (!timingSafeEqual(Buffer.from(expect), Buffer.from(m[2]))) return null;
  } catch {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export const isDemoToken = (t: string) => t.startsWith("d.") && t.split(".").length === 3;

/** Compact payment (short keys) so the id can live in a URL without Redis. */
export type CompactPayment = {
  a: string; c: string; u: string; um: string; r: string; rs: Payment["rate"]["source"];
  rl: number; rf: number; s: Payment["status"]; t: number; l: number; e: number;
  mid?: string; mn?: string; n?: string; w?: string; pa?: number; ps?: string; po?: PayoutRecord; bn?: string; l4?: string;
};

export function compactPayment(p: Payment, merchantName?: string): CompactPayment {
  return {
    a: p.fiatAmount, c: p.fiatCurrency, u: p.usdcTargetAtomic, um: p.usdcMint,
    r: p.rate.fiatPerUsdc, rs: p.rate.source, rl: p.rate.lastUpdatedAt, rf: p.rate.fetchedAt,
    s: p.status, t: p.createdAt, l: p.priceLockedUntil, e: p.expiresAt,
    ...(p.merchantId ? { mid: p.merchantId } : {}),
    ...(merchantName ? { mn: merchantName } : {}),
    ...(p.note ? { n: p.note } : {}),
    ...(p.merchantWallet ? { w: p.merchantWallet } : {}),
    ...(p.paidAt ? { pa: p.paidAt } : {}),
    ...(p.paidSignature ? { ps: p.paidSignature } : {}),
    ...(p.payout ? { po: p.payout } : {}),
    ...(p.bankName ? { bn: p.bankName } : {}),
    ...(p.accountLast4 ? { l4: p.accountLast4 } : {}),
  };
}

export function inflatePayment(token: string, b: CompactPayment): Payment {
  return {
    id: token,
    merchantWallet: b.w ?? "",
    fiatCurrency: b.c,
    fiatAmount: b.a,
    usdcMint: b.um,
    usdcTargetAtomic: b.u,
    rate: { fiatPerUsdc: b.r, source: b.rs, lastUpdatedAt: b.rl, fetchedAt: b.rf },
    status: b.s,
    createdAt: b.t,
    priceLockedUntil: b.l,
    expiresAt: b.e,
    idempotencyKey: "demo",
    attempts: [],
    ...(b.mid ? { merchantId: b.mid } : {}),
    ...(b.n ? { note: b.n } : {}),
    ...(b.mn ? { demoMerchantName: b.mn } : {}),
    ...(b.pa ? { paidAt: b.pa } : {}),
    ...(b.ps ? { paidSignature: b.ps } : {}),
    ...(b.po ? { payout: b.po } : {}),
    ...(b.bn ? { bankName: b.bn } : {}),
    ...(b.l4 ? { accountLast4: b.l4 } : {}),
  };
}

export function signPayment(p: Payment, merchantName?: string): string {
  return signPayload(compactPayment({ ...p, id: "" }, merchantName));
}

export function decodePayment(token: string): Payment | null {
  if (!isDemoToken(token)) return null;
  const b = verifyPayload<CompactPayment>(token);
  return b ? inflatePayment(token, b) : null;
}

export type DemoMerchant = {
  id: string; slug: string; businessName: string; contact: string; contactKind: "email" | "phone";
  createdAt: number; bankCode?: string; bankName?: string; accountNumber?: string; accountName?: string;
};

export const signMerchant = (m: DemoMerchant) => signPayload(m);
export const decodeMerchant = (t: string) => (isDemoToken(t) ? verifyPayload<DemoMerchant>(t) : null);
