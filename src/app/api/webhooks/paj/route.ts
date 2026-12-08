export const runtime = "nodejs";
import { getStore } from "@/lib/payments/store";
import { getPayouts } from "@/lib/payouts/index";
import { isDemoPayouts } from "@/lib/payouts/index";

/**
 * PAJ Cash webhook. PAJ POSTs here when an offramp order changes status.
 * Signature: x-paj-signature header = HMAC-SHA256(rawBody, PAJ_WEBHOOK_SECRET), hex.
 * Body: { orderId: string; status: string; referenceId?: string }
 *
 * We match by referenceId (= our payment ID) and update payout.status.
 */
export async function POST(req: Request) {
  if (isDemoPayouts()) {
    return Response.json({ ok: false, error: "WEBHOOK_NOT_AVAILABLE_IN_MOCK_MODE" }, { status: 400 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-paj-signature");
  const timestamp = req.headers.get("x-paj-timestamp");

  let event: { orderId: string; status: import("@/lib/payments/types").PayoutStatus; referenceId?: string };
  try {
    event = getPayouts().parseWebhook(rawBody, signature, timestamp);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes("SIGNATURE") ? 401 : 400;
    return Response.json({ ok: false, error: msg }, { status });
  }

  // Use referenceId from the parsed webhook event (= our payment ID)
  const paymentId = event.referenceId;
  if (!paymentId) return Response.json({ ok: true, note: "no referenceId, ignored" });

  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment?.payout) return Response.json({ ok: true, note: "payment not found or no payout" });

  // Only update if the order ID matches what we stored and the status changes
  if (payment.payout.orderId !== event.orderId) {
    return Response.json({ ok: true, note: "orderId mismatch, ignored" });
  }

  if (payment.payout.status !== event.status) {
    const now = Date.now();
    await store.setPayment({
      ...payment,
      payout: { ...payment.payout, status: event.status, updatedAt: now },
    });
  }

  return Response.json({ ok: true });
}
