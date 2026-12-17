export const runtime = "nodejs";

import { getPayouts, isDemoPayouts } from "@/lib/payouts";
import { handlePajWebhook } from "@/lib/payments/service";

/**
 * PAJ Cash webhook receiver.
 * PAJ signs every delivery with HMAC-SHA256 (X-PAJ-Timestamp + X-PAJ-Signature headers).
 * We verify the signature, then apply the status change to the matching payment.
 *
 * To register this URL in PAJ:
 *   PATCH /pub/v2/webhook  { rampWebhookURL: "https://yourdomain.com/api/webhooks/paj" }
 * Or pass webhookURL on each createOfframpOrder call (we do both).
 */
export async function POST(request: Request) {
  // Mock mode has no real webhooks
  if (isDemoPayouts()) {
    return Response.json({ ok: true, note: "mock mode — webhook ignored" });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return Response.json({ error: "INVALID_BODY" }, { status: 400 });
  }

  const headers: Record<string, string | null> = {
    "x-paj-timestamp": request.headers.get("x-paj-timestamp"),
    "x-paj-signature": request.headers.get("x-paj-signature"),
  };

  let event: ReturnType<ReturnType<typeof getPayouts>["parseWebhook"]>;
  try {
    const payouts = getPayouts();
    event = payouts.parseWebhook(rawBody, headers);
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "INVALID_WEBHOOK_SIGNATURE") {
      return Response.json({ error: "INVALID_SIGNATURE" }, { status: 401 });
    }
    console.error("[paj-webhook] parseWebhook error", code);
    return Response.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  try {
    await handlePajWebhook({
      orderId: event.orderId,
      referenceId: event.referenceId,
      newStatus: event.status,
    });
  } catch (e) {
    console.error("[paj-webhook] handlePajWebhook error", e);
    // Return 200 to prevent PAJ from retrying a logic error; real infra errors can return 500
    return Response.json({ ok: false, error: "INTERNAL" });
  }

  return Response.json({ ok: true });
}
