export const runtime = "nodejs";
import { z } from "zod";
import { createPayment, toPublicPayment } from "@/lib/payments/service";
import { verifyAdminToken, errorResponse } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { env } from "@/config/env";

const CreatePaymentSchema = z.object({
  fiatCurrency: z.string().min(1).max(10),
  fiatAmount: z.string().min(1).max(20),
});

export async function POST(request: Request) {
  // Admin token check
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!verifyAdminToken(token)) return errorResponse("UNAUTHORIZED", undefined, 401);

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
    const payment = await createPayment({ ...parsed.data, idempotencyKey });
    return Response.json(
      { payment: toPublicPayment(payment), url: `${env.APP_ORIGIN}/pay/${payment.id}` },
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
