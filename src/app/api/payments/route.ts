export const runtime = "nodejs";
import { z } from "zod";
import { createPayment, toPublicPayment } from "@/lib/payments/service";
import { verifyAdminToken, errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { merchantFromRequest, indexPayment } from "@/lib/merchants/service";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { env } from "@/config/env";

const CreatePaymentSchema = z.object({
  fiatCurrency: z.string().min(1).max(10),
  fiatAmount: z.string().min(1).max(20),
  note: z.string().trim().max(80).optional(),
});

export async function POST(request: Request) {
  // Signed-in merchant (session cookie) or the admin token (single-merchant API use).
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  const merchant = token ? null : await merchantFromRequest(request);
  if (merchant) {
    if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
    if (!merchant.bankCode) return errorResponse("BANK_REQUIRED", undefined, 409);
  } else if (!verifyAdminToken(token)) {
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

  try {
    const { note, ...rest } = parsed.data;
    const payment = await createPayment({
      ...rest, idempotencyKey,
      ...(merchant ? { merchantId: merchant.id, merchantName: merchant.businessName, fiatCurrency: "ngn", ...(merchant.bankName ? { bankName: merchant.bankName } : {}), ...(merchant.accountNumber ? { accountLast4: merchant.accountNumber.slice(-4) } : {}), ...(note ? { note } : {}) } : {}),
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
