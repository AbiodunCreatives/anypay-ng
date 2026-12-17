export const runtime = "nodejs";
import { getStore } from "@/lib/payments/store";
import { errorResponse, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { getPayouts } from "@/lib/payouts";
import type { Payment } from "@/lib/payments/types";

/** Poll the PAJ order status for a confirmed payment's naira payout. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);
  if (!checkRateLimit(`payout:${getClientIp(req)}`, 60).ok) return errorResponse("RATE_LIMITED", undefined, 429);

  const store = await getStore();
  let payment: Payment | null = await store.getPayment(id);
  if (!payment) return errorResponse("PAYMENT_NOT_FOUND", undefined, 404);
  if (!payment.pajOrder) return Response.json({ payout: null });

  // Refresh order status if not terminal
  const rec = payment.pajOrder;
  if (rec.status !== "COMPLETED" && rec.status !== "ERROR") {
    try {
      const payouts = getPayouts();
      const next = await payouts.getOrderStatus({ orderId: rec.orderId, status: rec.status, createdAt: rec.createdAt });
      if (next !== rec.status) {
        payment = { ...payment, pajOrder: { ...rec, status: next, updatedAt: Date.now() } };
        await store.setPayment(payment);
      }
    } catch { /* non-fatal */ }
  }

  const r = payment.pajOrder!;
  return Response.json({
    payout: {
      status: r.status,
      demo: getPayouts().mode === "mock",
      bankName: r.bankName,
      accountLast4: r.accountLast4,
    },
  });
}
