export const runtime = "nodejs";
import { z } from "zod";
import { createForMerchant } from "@/lib/payments/createForMerchant";
import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { merchantFromRequest } from "@/lib/merchants/service";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

const CreatePaymentSchema = z.object({
  fiatCurrency: z.literal("ngn").optional(),
  fiatAmount: z.string().min(1).max(20),
  note: z.string().trim().max(80).optional(),
}).strict();

/** Signed-in merchant only: creates a payment that settles to the caller's own bank account. */
export async function POST(request: Request) {
  if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  const merchant = await merchantFromRequest(request);
  if (!merchant) return errorResponse("UNAUTHORIZED", undefined, 401);
  if (!merchant.bankCode || !merchant.accountNumber) return errorResponse("BANK_REQUIRED", undefined, 409);

  const rl = checkRateLimit(`create-payment:${merchant.id}:${getClientIp(request)}`, 20);
  if (!rl.ok) return errorResponse("RATE_LIMITED", undefined, 429);

  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.length > 100) return errorResponse("MISSING_IDEMPOTENCY_KEY");

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("INVALID_JSON"); }
  const parsed = CreatePaymentSchema.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", parsed.error.message);

  return createForMerchant(merchant, { fiatAmount: parsed.data.fiatAmount, note: parsed.data.note, idempotencyKey });
}
