export const runtime = "nodejs";
import { getStore } from "@/lib/payments/store";
import { toPublicPayment } from "@/lib/payments/service";
import { errorResponse, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { env } from "@/config/env";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);

  if (!checkRateLimit(`payment:${getClientIp(req)}`, 60).ok) return errorResponse("RATE_LIMITED", undefined, 429);

  const store = await getStore();
  const payment = await store.getPayment(id);
  if (!payment) return errorResponse("PAYMENT_NOT_FOUND", undefined, 404);

  return Response.json({
    payment: toPublicPayment(payment),
    merchantName: env.MERCHANT_NAME,
  });
}
