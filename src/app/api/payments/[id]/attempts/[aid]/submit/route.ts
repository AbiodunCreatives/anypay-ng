export const runtime = "nodejs";
import { z } from "zod";
import { submitAttempt } from "@/lib/payments/service";
import { errorResponse, hasForeignOrigin, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

const SubmitSchema = z.object({
  signedTransactionBase64: z.string().min(1).max(2300), // ~1700 bytes base64-encoded
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; aid: string }> }
) {
  const { id, aid } = await params;
  if (!PAYMENT_ID_RE.test(id) || !PAYMENT_ID_RE.test(aid)) {
    return errorResponse("INVALID_ID", undefined, 400);
  }

  if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  const ip = getClientIp(request);
  const rl = checkRateLimit(`submit:${ip}`, 10);
  if (!rl.ok) return errorResponse("RATE_LIMITED", undefined, 429);

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("INVALID_JSON"); }
  const parsed = SubmitSchema.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", parsed.error.message);

  try {
    const result = await submitAttempt({
      paymentId: id,
      attemptId: aid,
      signedTransactionBase64: parsed.data.signedTransactionBase64,
    });
    return Response.json(result);
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    const statusMap: Record<string, number> = {
      PAYMENT_NOT_FOUND: 404, ATTEMPT_NOT_FOUND: 404, ALREADY_PAID: 409,
      WRONG_ATTEMPT_STATUS: 409, QUOTE_EXPIRED: 410, PAYMENT_EXPIRED: 410,
      WALLET_MODIFIED_TX: 422, UNSAFE_TX: 422, BAD_SIGNATURE: 422,
      MISSING_SHOPPER_SIGNATURE: 422, SIMULATION_FAILED_POST_SIGN: 502,
    };
    return errorResponse(code, undefined, statusMap[code] ?? 500);
  }
}
