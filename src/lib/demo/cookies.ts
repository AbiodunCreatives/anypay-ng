import "server-only";
import { decodePayment, isDemoToken, isHostedDemo, signPayload, verifyPayload } from "./token";
import type { Payment } from "@/lib/payments/types";

export const PENDING_COOKIE = "anypay_demo_pending";
export const PAYS_COOKIE = "anypay_demo_pays";
export const OVERLAY_COOKIE = "anypay_demo_overlay";

type Jar = { get(n: string): { value: string } | undefined; set(n: string, v: string, o: Record<string, unknown>): void } | null;

async function jar(): Promise<Jar> {
  if (!isHostedDemo()) return null;
  try {
    const { cookies } = await import("next/headers");
    return await cookies();
  } catch {
    return null;
  }
}

const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 30 * 24 * 3600, secure: process.env.NODE_ENV === "production" };

export async function setDemoCookie(name: string, value: string) {
  const j = await jar();
  if (j) j.set(name, value, opts);
}

export async function getDemoCookie(name: string): Promise<string | undefined> {
  const j = await jar();
  return j?.get(name)?.value;
}

export async function writePending(p: { businessName?: string; contact: string; kind: "email" | "phone" }) {
  await setDemoCookie(PENDING_COOKIE, signPayload(p));
}

export async function readPending(): Promise<{ businessName?: string; contact: string; kind: "email" | "phone" } | null> {
  const v = await getDemoCookie(PENDING_COOKIE);
  return v ? verifyPayload(v) : null;
}

/** Payment tokens belonging to this browser, plus optional overlays (old id → paid token). */
type PayJar = { ids: string[]; overlay: Record<string, string> };

async function readPayJar(): Promise<PayJar> {
  const raw = await getDemoCookie(PAYS_COOKIE);
  return (raw ? verifyPayload<PayJar>(raw) : null) ?? { ids: [], overlay: {} };
}

async function writePayJar(p: PayJar) {
  await setDemoCookie(PAYS_COOKIE, signPayload({ ids: p.ids.slice(0, 12), overlay: p.overlay }));
}

export async function indexDemoPayment(id: string) {
  const p = await readPayJar();
  p.ids = [id, ...p.ids.filter((x) => x !== id)];
  await writePayJar(p);
}

export async function overlayDemoPayment(oldId: string, next: Payment) {
  const p = await readPayJar();
  p.overlay[oldId] = next.id;
  p.overlay[next.id] = next.id;
  p.ids = [next.id, ...p.ids.filter((x) => x !== next.id && x !== oldId)];
  await writePayJar(p);
}

export async function listDemoPayments(merchantId?: string): Promise<Payment[]> {
  const p = await readPayJar();
  const out: Payment[] = [];
  for (const id of p.ids) {
    const pay = decodePayment(id);
    if (pay && (!merchantId || pay.merchantId === merchantId)) out.push(pay);
  }
  return out;
}

export async function overlayLookup(id: string): Promise<Payment | null> {
  const p = await readPayJar();
  const next = p.overlay[id];
  return next ? decodePayment(next) : null;
}

export { isDemoToken };
