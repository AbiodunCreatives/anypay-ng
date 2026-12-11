export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { isAddress } from "@solana/kit";
import { z } from "zod";
import { env } from "@/config/env";
import { transactionRequest } from "@/lib/payments/service";
import { getStore } from "@/lib/payments/store";
import { PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { SOLANA_PAY_CORS, walletError } from "@/lib/solanaPay/messages";

/**
 * Solana Pay transaction request (https://docs.solanapay.com/spec#specification-transaction-request).
 * GET  -> { label, icon }                      shown by the wallet before it asks for the tx
 * POST { account } -> { transaction, message }  unsigned swap-and-pay tx for that account, fee payer = account
 *
 * Wallets call this cross-origin, so the browser origin guard does not apply here (no cookies or sessions are read;
 * the payment id + token in the URL are the only inputs). Rate limits and strict input validation still apply.
 */

const MAX_BODY_BYTES = 1024;
const BodySchema = z.object({ account: z.string().min(32).max(44) });

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: SOLANA_PAY_CORS });
}

function fail(code: string, retryAfter?: number, detail?: string): Response {
  const { status, message } = walletError(code);
  const headers: Record<string, string> = { ...SOLANA_PAY_CORS };
  if (retryAfter) headers["Retry-After"] = String(retryAfter);
  // `message` is what wallets display; `error.code` is for our own UI and logs.
  return Response.json({ message, error: { code, detail } }, { status, headers });
}

function parseToken(request: Request): string | null {
  const token = new URL(request.url).searchParams.get("token");
  return token && token.length >= 32 && token.length <= 44 && isAddress(token) ? token : null;
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: SOLANA_PAY_CORS });
}

export async function GET(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  if (!PAYMENT_ID_RE.test(paymentId)) return fail("INVALID_PAYMENT_ID");
  if (!parseToken(request)) return fail("INVALID_MINT");
  const rl = checkRateLimit(`sp-get:${getClientIp(request)}`, 60);
  if (!rl.ok) return fail("RATE_LIMITED", rl.retryAfterSeconds);
  // The wallet shows this label before asking for the tx: the merchant's own business name.
  const payment = await (await getStore()).getPayment(paymentId);
  if (!payment) return fail("PAYMENT_NOT_FOUND");
  const label = (payment.merchantName ?? "Rempa merchant").slice(0, 60);
  return json({ label, icon: `${env.APP_ORIGIN.replace(/\/$/, "")}/rempa-icon.png` });
}

export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  if (!PAYMENT_ID_RE.test(paymentId)) return fail("INVALID_PAYMENT_ID");
  const token = parseToken(request);
  if (!token) return fail("INVALID_MINT");

  const ip = getClientIp(request);
  const rl = checkRateLimit(`sp-post:${ip}`, 10);
  if (!rl.ok) return fail("RATE_LIMITED", rl.retryAfterSeconds);
  // Per-payment cap too: anyone who can see the QR can scan it, so bound how often a quote can be replaced.
  const rlPay = checkRateLimit(`sp-post-pay:${paymentId}`, 30);
  if (!rlPay.ok) return fail("RATE_LIMITED", rlPay.retryAfterSeconds);

  let raw: string;
  try { raw = await request.text(); } catch { return fail("INVALID_JSON"); }
  if (raw.length > MAX_BODY_BYTES) return fail("INVALID_JSON");
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return fail("INVALID_JSON"); }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success || !isAddress(parsed.data.account)) return fail("INVALID_ACCOUNT");

  try {
    const r = await transactionRequest({ paymentId, account: parsed.data.account, inputMint: token });
    return json({ transaction: r.transaction, message: r.message });
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (walletError(code).status >= 500) console.error("[solana-pay] transaction request failed", code);
    return fail(code, undefined, (e as { stops?: string[] }).stops?.join(","));
  }
}
