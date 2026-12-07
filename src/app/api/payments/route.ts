export const runtime = "nodejs";
import { z } from "zod";
import { createPayment, toPublicPayment } from "@/lib/payments/service";
import { verifyAdminToken, errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { merchantFromRequest, indexPayment, getMerchantBySlug } from "@/lib/merchants/service";
import { getStore } from "@/lib/payments/store";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { isHostedDemo, decodeMerchant, isDemoToken } from "@/lib/demo/token";
import { env } from "@/config/env";
import type { Merchant } from "@/lib/merchants/types";

const CreatePaymentSchema = z.object({
  fiatCurrency: z.string().min(1).max(10),
  fiatAmount: z.string().min(1).max(20),
  note: z.string().trim().max(80).optional(),
  // Buyer-initiated: pass the merchantId when paying via a static /p/[slug] link.
  // On the hosted demo this may be a signed merchant token (what the QR encodes).
  merchantId: z.string().max(600).optional(),
  // Alternative: a signed merchant token, independent of the id.
  merchantToken: z.string().max(600).optional(),
});

export async function POST(request: Request) {
  // Three auth paths:
  //  1. Signed-in merchant session cookie  → merchant dashboard "New payment"
  //  2. Admin Bearer token                 → single-merchant API / merchant.html
  //  3. merchantId in body                 → buyer paying via /p/[slug] static QR
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  const sessionMerchant = token ? null : await merchantFromRequest(request);

  if (sessionMerchant) {
    if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
    if (!sessionMerchant.bankCode) return errorResponse("BANK_REQUIRED", undefined, 409);
  } else if (!verifyAdminToken(token) && !request.headers.get("content-type")?.includes("application/json")) {
    return errorResponse("UNAUTHORIZED", undefined, 401);
  }

  // Rate limit
  const ip = getClientIp(request);
  const rl = checkRateLimit(`create-payment:${ip}`, 10);
  if (!rl.ok) return errorResponse("RATE_LIMITED", undefined, 429);

  // Idempotency key
  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey) return errorResponse("MISSING_IDEMPOTENCY_KEY");

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("INVALID_JSON"); }

  const parsed = CreatePaymentSchema.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", parsed.error.message);

  // Resolve the merchant: session > admin token > buyer-initiated merchantId/merchantToken
  let merchant: Merchant | null = sessionMerchant;
  if (!merchant && !verifyAdminToken(token)) {
    const buyerId = parsed.data.merchantId;
    const buyerTok = parsed.data.merchantToken;
    if (buyerId || buyerTok) {
      if (buyerId) {
        const store = await getStore();
        merchant = await store.getKV<Merchant>(`merchant:${buyerId}`);
        if (!merchant && isHostedDemo()) {
          // On the hosted demo there is no merchant KV: the buyer may pass a signed
          // merchant token, or the seeded demo merchant's slug.
          merchant = decodeMerchant(buyerId);
          if (!merchant && !isDemoToken(buyerId)) merchant = await getMerchantBySlug(buyerId);
        }
      }
      if (!merchant && buyerTok) merchant = decodeMerchant(buyerTok);
      if (!merchant) return errorResponse("NOT_FOUND", undefined, 404);
      if (!merchant.bankCode) return errorResponse("BANK_REQUIRED", undefined, 409);
    } else {
      return errorResponse("UNAUTHORIZED", undefined, 401);
    }
  }

  try {
    const { note, merchantId: _mid, merchantToken: _mtok, ...rest } = parsed.data;
    const last4 = merchant?.accountNumber?.slice(-4) ?? merchant?.accountLast4;
    const payment = await createPayment({
      ...rest, idempotencyKey,
      ...(merchant ? {
        merchantId: merchant.id,
        merchantName: merchant.businessName,
        fiatCurrency: "ngn",
        ...(merchant.bankName ? { bankName: merchant.bankName } : {}),
        ...(last4 ? { accountLast4: last4 } : {}),
        ...(note ? { note } : {}),
      } : {}),
    });
    if (merchant) await indexPayment(merchant.id, payment.id);
    return Response.json(
      { payment: toPublicPayment(payment, merchant?.businessName), url: `${env.APP_ORIGIN}/pay/${payment.id}` },
      { status: 201 }
    );
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "CURRENCY_NOT_ALLOWED" || code === "CURRENCY_NOT_SUPPORTED") return errorResponse(code, undefined, 422);
    if (code === "IDEMPOTENCY_KEY_REUSED") return errorResponse(code, undefined, 409);
    if (code === "MERCHANT_NOT_READY") return errorResponse(code, undefined, 503);
    if (code.startsWith("AMOUNT")) return errorResponse(code, undefined, 422);
    if (code === "RATE_STALE") return errorResponse(code, undefined, 503);
    console.error("createPayment error", e);
    return errorResponse("INTERNAL", code, 500);
  }
}
