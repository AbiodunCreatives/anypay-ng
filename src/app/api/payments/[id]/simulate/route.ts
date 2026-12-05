export const runtime = "nodejs";
import { simulateDemoPayment } from "@/lib/demo/simulate";
import { toPublicPayment } from "@/lib/payments/service";
import { isDemoPayouts } from "@/lib/payouts";
import { errorResponse, hasForeignOrigin, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { getStore } from "@/lib/payments/store";
import type { Merchant } from "@/lib/merchants/types";
import { env } from "@/config/env";

/** Hosted demo only: mark the payment paid and naira "sent", without a real chain or PAJ call. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);
  if (hasForeignOrigin(req)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  if (!checkRateLimit(`simulate:${getClientIp(req)}`, 20).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  try {
    const payment = await simulateDemoPayment(id);
    const store = await getStore();
    const merchant = payment.merchantId ? await store.getKV<Merchant>(`merchant:${payment.merchantId}`) : null;
    const name = merchant?.businessName ?? payment.demoMerchantName ?? env.MERCHANT_NAME;
    return Response.json({ payment: toPublicPayment(payment, name, isDemoPayouts()), id: payment.id });
  } catch (e) {
    const code = e instanceof Error ? e.message : "INTERNAL";
    if (code === "NOT_DEMO") return errorResponse(code, undefined, 403);
    if (code === "PAYMENT_NOT_FOUND") return errorResponse(code, undefined, 404);
    if (code === "PAYMENT_EXPIRED") return errorResponse(code, undefined, 410);
    console.error("simulate", e);
    return errorResponse("INTERNAL", undefined, 500);
  }
}
