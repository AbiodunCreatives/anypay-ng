import "server-only";
import { nanoid } from "nanoid";
import { getStore } from "@/lib/payments/store";
import type { Payment } from "@/lib/payments/types";
import type { Merchant } from "./types";
import { parseContact, validBusinessName } from "./contact";
export { toPublicMerchant } from "./types";
import { getPayouts } from "@/lib/payouts";
import { isHostedDemo, signMerchant, decodeMerchant, merchantSlugToken, DEMO_MERCHANT_SLUG, staticDemoMerchant } from "@/lib/demo/token";
import { writePending, readPending, listDemoPayments, setDemoCookie } from "@/lib/demo/cookies";

const OTP_TTL = 10 * 60;
const SESSION_TTL = 30 * 24 * 3600;
const MAX_INDEX = 300;
export const SESSION_COOKIE = "anypay_session";

/** Convert a business name to a URL-safe slug, e.g. "Hanga Frames" → "hanga-frames" */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Ensure a slug is unique by appending a short suffix if needed. */
async function uniqueSlug(base: string): Promise<string> {
  const store = await getStore();
  let slug = base;
  let attempt = 0;
  while (await store.getKV<string>(`merchant-slug:${slug}`)) {
    attempt++;
    slug = `${base}-${nanoid(4)}`;
    if (attempt > 10) { slug = `${base}-${nanoid(8)}`; break; }
  }
  return slug;
}

/** Look up a merchant by their public slug. Returns null if not found.
 *  Hosted demo (no Redis): the seeded demo merchant resolves statically, and a signed
 *  merchant token may be used AS the slug (that is what the static QR encodes). */
export async function getMerchantBySlug(slug: string): Promise<Merchant | null> {
  const store = await getStore();
  const id = await store.getKV<string>(`merchant-slug:${slug}`);
  if (id) {
    const byId = await store.getKV<Merchant>(`merchant:${id}`);
    if (byId) return byId;
  }
  if (isHostedDemo()) {
    if (slug === DEMO_MERCHANT_SLUG) return staticDemoMerchant();
    const demo = decodeMerchant(slug);
    if (demo?.slug) return demo;
  }
  return null;
}

/** The slug a /p/ URL (and the static QR) must use for this merchant. Hosted demo: the
 *  seeded merchant keeps its pretty slug; every other merchant uses a signed token. */
export function paySlugFor(m: Merchant): string {
  if (!isHostedDemo() || m.slug === DEMO_MERCHANT_SLUG) return m.slug;
  return merchantSlugToken(m);
}

/**
 * Sign-in code delivery behind an interface. Only a MOCK exists: the code is always 123456 and the UI says so
 * ("Demo mode"). Swap in an SMS/email sender here; nothing else changes.
 */
export interface CodeSender {
  readonly demo: boolean;
  send(contact: string): Promise<{ code: string }>;
}

export const mockCodeSender: CodeSender = { demo: true, async send() { return { code: "123456" }; } };
let sender: CodeSender = mockCodeSender;
export function setCodeSender(s: CodeSender) { sender = s; }
export function isDemoAuth() { return isHostedDemo() || sender.demo; }

type Pending = { businessName: string; contact: string; kind: "email" | "phone"; code: string; tries: number };

export async function startSignup(input: { businessName: string; contact: string }) {
  const name = validBusinessName(input.businessName);
  if (!name) throw new Error("INVALID_BUSINESS_NAME");
  const contact = parseContact(input.contact);
  if (!contact) throw new Error("INVALID_CONTACT");
  if (isHostedDemo()) {
    await writePending({ businessName: name, contact: contact.value, kind: contact.kind });
    return { contact: contact.value, demo: true, demoCode: "123456" };
  }
  const { code } = await sender.send(contact.value);
  const store = await getStore();
  await store.setKV<Pending>(`otp:${contact.value}`, { businessName: name, contact: contact.value, kind: contact.kind, code, tries: 0 }, OTP_TTL);
  return { contact: contact.value, demo: sender.demo, ...(sender.demo ? { demoCode: code } : {}) };
}

/** Returning merchants: send a code only if an account exists for this contact. */
export async function startSignin(input: { contact: string }) {
  const contact = parseContact(input.contact);
  if (!contact) throw new Error("INVALID_CONTACT");
  if (isHostedDemo()) {
    await writePending({ contact: contact.value, kind: contact.kind });
    return { contact: contact.value, demo: true, demoCode: "123456" };
  }
  const store = await getStore();
  const id = await store.getKV<string>(`merchant-contact:${contact.value}`);
  const merchant = id ? await store.getKV<Merchant>(`merchant:${id}`) : null;
  if (!merchant) throw new Error("NO_ACCOUNT");
  const { code } = await sender.send(contact.value);
  await store.setKV<Pending>(`otp:${contact.value}`, { businessName: merchant.businessName, contact: contact.value, kind: contact.kind, code, tries: 0 }, OTP_TTL);
  return { contact: contact.value, demo: sender.demo, ...(sender.demo ? { demoCode: code } : {}) };
}

export async function verifySignup(input: { contact: string; code: string; businessName?: string }): Promise<{ merchant: Merchant; token: string }> {
  const contact = parseContact(input.contact);
  if (!contact) throw new Error("INVALID_CONTACT");
  if (isHostedDemo()) {
    if (input.code.trim() !== "123456") throw new Error("CODE_WRONG");
    const pending = await readPending();
    const name = validBusinessName(input.businessName ?? "") || pending?.businessName || "Demo shop";
    let slug = slugify(name);
    // The seeded demo merchant owns this slug statically; keep it unique so paySlugFor's
    // token fallback kicks in for a merchant with the same name.
    if (slug === DEMO_MERCHANT_SLUG) slug = `${slug}-shop`;
    const merchant: Merchant = {
      id: nanoid(14),
      slug,
      businessName: name,
      contact: contact.value,
      contactKind: pending?.kind ?? contact.kind,
      createdAt: Date.now(),
    };
    const token = signMerchant(merchant);
    return { merchant, token };
  }
  const store = await getStore();
  const key = `otp:${contact.value}`;
  const pending = await store.getKV<Pending>(key);
  if (!pending) throw new Error("CODE_EXPIRED");
  if (pending.tries >= 5) { await store.delKV(key); throw new Error("CODE_EXPIRED"); }
  if (pending.code !== input.code.trim()) {
    await store.setKV(key, { ...pending, tries: pending.tries + 1 }, OTP_TTL);
    throw new Error("CODE_WRONG");
  }
  await store.delKV(key);
  const existingId = await store.getKV<string>(`merchant-contact:${contact.value}`);
  let merchant = existingId ? await store.getKV<Merchant>(`merchant:${existingId}`) : null;
  if (!merchant) {
    const slug = await uniqueSlug(slugify(pending.businessName));
    merchant = { id: nanoid(14), slug, businessName: pending.businessName, contact: contact.value, contactKind: pending.kind, createdAt: Date.now() };
    await store.setKV(`merchant:${merchant.id}`, merchant);
    await store.setKV(`merchant-contact:${contact.value}`, merchant.id);
    await store.setKV(`merchant-slug:${slug}`, merchant.id);
  }
  const token = await createSession(merchant.id);
  return { merchant, token };
}

export async function createSession(merchantId: string, token = nanoid(32)): Promise<string> {
  const store = await getStore();
  await store.setKV(`session:${token}`, { merchantId }, SESSION_TTL);
  return token;
}

export async function destroySession(token: string | null) {
  if (token) await (await getStore()).delKV(`session:${token}`);
}

export async function merchantFromToken(token: string | null | undefined): Promise<Merchant | null> {
  if (!token) return null;
  const demo = decodeMerchant(token);
  if (demo) return demo;
  if (token.length > 80) return null;
  const store = await getStore();
  const sess = await store.getKV<{ merchantId: string }>(`session:${token}`);
  return sess ? store.getKV<Merchant>(`merchant:${sess.merchantId}`) : null;
}

export function tokenFromRequest(req: Request): string | null {
  const m = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(req.headers.get("cookie") ?? "");
  return m ? decodeURIComponent(m[1]) : null;
}

export async function merchantFromRequest(req: Request) {
  return merchantFromToken(tokenFromRequest(req));
}

export function sessionCookie(token: string, clear = false): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${clear ? "" : encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_TTL}${secure}`;
}

export async function saveBank(merchant: Merchant, input: { bankCode: string; accountNumber: string }): Promise<Merchant> {
  const payouts = getPayouts();
  const [banks, resolved] = await Promise.all([payouts.getBanks(), payouts.resolveAccount(input)]);
  if (!resolved.ok) throw new Error(`ACCOUNT_${resolved.code}`);
  const bank = banks.find((b) => b.code === input.bankCode);
  if (!bank) throw new Error("ACCOUNT_INVALID");
  const updated: Merchant = { ...merchant, bankCode: bank.code, bankName: bank.name, accountNumber: input.accountNumber, accountName: resolved.accountName };
  if (isHostedDemo()) {
    await setDemoCookie("anypay_session", signMerchant(updated));
    return updated;
  }
  await (await getStore()).setKV(`merchant:${merchant.id}`, updated);
  return updated;
}

export async function indexPayment(merchantId: string, paymentId: string) {
  if (isHostedDemo()) {
    const { indexDemoPayment } = await import("@/lib/demo/cookies");
    await indexDemoPayment(paymentId);
    return;
  }
  const store = await getStore();
  const ids = (await store.getKV<string[]>(`merchant-payments:${merchantId}`)) ?? [];
  await store.setKV(`merchant-payments:${merchantId}`, [paymentId, ...ids.filter((i) => i !== paymentId)].slice(0, MAX_INDEX));
}

export async function listMerchantPayments(merchantId: string): Promise<Payment[]> {
  if (isHostedDemo()) {
    const fromCookie = await listDemoPayments(merchantId);
    if (fromCookie.length) return fromCookie;
  }
  const store = await getStore();
  const ids = (await store.getKV<string[]>(`merchant-payments:${merchantId}`)) ?? [];
  const all = await Promise.all(ids.map((id) => store.getPayment(id)));
  return all.filter((p): p is Payment => !!p && p.merchantId === merchantId);
}
