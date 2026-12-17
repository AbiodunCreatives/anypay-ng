import { createHmac, timingSafeEqual } from "node:crypto";
import type { Payment } from "@/lib/payments/types";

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
  } catch { return null; }
  try {
    return JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")) as T;
  } catch { return null; }
}

export const isDemoToken = (t: string) => t.startsWith("d.") && t.split(".").length === 3;

/** Compact payment (short keys) so the id can live in a URL without Redis. */
export type CompactPayment = {
  a: string;   // fiatAmount
  c: string;   // fiatCurrency
  s: Payment["status"];
  t: number;   // createdAt
  e: number;   // expiresAt
  mid?: string;
  mn?: string; // demoMerchantName
  n?: string;  // note
  pa?: number; // paidAt
  bn?: string; // bankName
  l4?: string; // accountLast4
  r?: string;  // rate.fiatPerUsdc
  rs?: string; // rate.source
  rf?: number; // rate.fetchedAt
};

export function compactPayment(p: Payment, merchantName?: string): CompactPayment {
  return {
    a: p.fiatAmount,
    c: p.fiatCurrency,
    s: p.status,
    t: p.createdAt,
    e: p.expiresAt,
    ...(p.merchantId ? { mid: p.merchantId } : {}),
    ...(merchantName ? { mn: merchantName } : {}),
    ...(p.note ? { n: p.note } : {}),
    ...(p.paidAt ? { pa: p.paidAt } : {}),
    ...(p.bankName ? { bn: p.bankName } : {}),
    ...(p.accountLast4 ? { l4: p.accountLast4 } : {}),
    ...(p.rate ? { r: p.rate.fiatPerUsdc, rs: p.rate.source, rf: p.rate.fetchedAt } : {}),
  };
}

export function inflatePayment(token: string, b: CompactPayment): Payment {
  return {
    id: token,
    fiatCurrency: b.c,
    fiatAmount: b.a,
    status: b.s,
    createdAt: b.t,
    expiresAt: b.e,
    idempotencyKey: "demo",
    ...(b.mid ? { merchantId: b.mid } : {}),
    ...(b.n ? { note: b.n } : {}),
    ...(b.mn ? { demoMerchantName: b.mn } : {}),
    ...(b.pa ? { paidAt: b.pa } : {}),
    ...(b.bn ? { bankName: b.bn } : {}),
    ...(b.l4 ? { accountLast4: b.l4 } : {}),
    ...(b.r ? { rate: { fiatPerUsdc: b.r, source: (b.rs ?? "demo:fixed-rate") as Payment["rate"] extends { source: infer S } | undefined ? S : never, fetchedAt: b.rf ?? 0 } } : {}),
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
  accountLast4?: string;
};

export const signMerchant = (m: DemoMerchant) => signPayload(m);
export const decodeMerchant = (t: string) => (isDemoToken(t) ? verifyPayload<DemoMerchant>(t) : null);

export const DEMO_MERCHANT_SLUG = "adebayo-gadgets";

export function staticDemoMerchant(): DemoMerchant {
  return {
    id: "demoMerchant0001", slug: DEMO_MERCHANT_SLUG, businessName: "Adebayo Gadgets",
    contact: "08031234567", contactKind: "phone", createdAt: Date.now() - 3 * 86_400_000,
    bankCode: "058", bankName: "Guaranty Trust Bank", accountNumber: "0123454821", accountName: "Adebayo Gadgets",
  };
}

export function merchantSlugToken(m: DemoMerchant): string {
  const last4 = m.accountNumber?.slice(-4) ?? m.accountLast4;
  return signPayload({
    id: m.id, slug: m.slug, businessName: m.businessName, contact: m.contact, contactKind: m.contactKind, createdAt: m.createdAt,
    ...(m.bankCode ? { bankCode: m.bankCode } : {}),
    ...(m.bankName ? { bankName: m.bankName } : {}),
    ...(m.accountName ? { accountName: m.accountName } : {}),
    ...(last4 ? { accountLast4: last4 } : {}),
  });
}
