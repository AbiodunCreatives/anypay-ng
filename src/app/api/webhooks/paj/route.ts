export const runtime = "nodejs";
import { getStore } from "@/lib/payments/store";
import { getPayouts } from "@/lib/payouts/index";
import type { WebhookEvent } from "@/lib/payouts/types";

/**
 * PAJ Cash v2 webhook: PAJ POSTs here on every offramp order status change (INIT → PROCESSING → COMPLETED | ERROR).
 * Signature (docs.paj.cash/concepts/webhook-signatures): headers X-PAJ-Timestamp (unix seconds) and
 * X-PAJ-Signature: v1=<hex HMAC-SHA256 of `${timestamp}.${rawBody}` with PAJ_WEBHOOK_SECRET>; stale (>5 min) rejected.
 * Body: the order (TransactionInterfaceDto) — `id` is the PAJ order id, `referenceId` is our payment id.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-paj-signature");
  const timestamp = req.headers.get("x-paj-timestamp");

  let event: WebhookEvent;
  try {
    event = getPayouts().parseWebhook(rawBody, signature, timestamp);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes("SIGNATURE") || msg.includes("TIMESTAMP") ? 401 : 400;
    console.warn("[paj-webhook] rejected", msg);
    return Response.json({ ok: false, error: msg }, { status });
  }

  const paymentId = event.referenceId;
  if (!paymentId) return Response.json({ ok: true, note: "no referenceId, ignored" });

  const store = await getStore();
  const lock = await store.acquireLock(paymentId);
  try {
    const payment = await store.getPayment(paymentId);
    if (!payment?.payout) return Response.json({ ok: true, note: "payment not found or no payout" });
    // A stray or older order for the same referenceId (PAJ doesn't dedupe) must never move this payment's status.
    if (payment.payout.orderId !== event.orderId) {
      console.warn("[paj-webhook] orderId mismatch", { paymentId, stored: payment.payout.orderId, got: event.orderId });
      return Response.json({ ok: true, note: "orderId mismatch, ignored" });
    }
    // Terminal states stick.
    if (payment.payout.status !== event.status && payment.payout.status !== "COMPLETED" && payment.payout.status !== "ERROR") {
      await store.setPayment({ ...payment, payout: { ...payment.payout, status: event.status, updatedAt: Date.now() } });
    }
  } finally {
    await lock();
  }
  return Response.json({ ok: true });
}
