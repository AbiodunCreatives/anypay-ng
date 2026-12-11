import "server-only";
import { createPayment, toPublicPayment } from "@/lib/payments/service";
import { indexPayment } from "@/lib/merchants/service";
import { errorResponse } from "@/lib/security/headers";
import { env } from "@/config/env";
import type { Merchant } from "@/lib/merchants/types";

/** Shared by the merchant dashboard (above) and the public shop page (/api/m/[slug]/payments). */
export async function createForMerchant(
  merchant: Merchant,
  input: { fiatAmount: string; note?: string; idempotencyKey: string },
): Promise<Response> {
  try {
    const payment = await createPayment({
      fiatAmount: input.fiatAmount,
      idempotencyKey: input.idempotencyKey,
      merchantId: merchant.id,
      merchantName: merchant.businessName,
      ...(input.note ? { note: input.note } : {}),
    });
    await indexPayment(merchant.id, payment.id);
    return Response.json(
      { payment: toPublicPayment(payment), url: `${env.APP_ORIGIN.replace(/\/$/, "")}/pay/${payment.id}` },
      { status: 201 },
    );
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "IDEMPOTENCY_KEY_REUSED") return errorResponse(code, undefined, 409);
    if (code.startsWith("AMOUNT")) return errorResponse(code, undefined, 422);
    if (code === "RATE_STALE" || code === "CG_UNAVAILABLE") return errorResponse(code, undefined, 503);
    console.error("createPayment error", e);
    return errorResponse("INTERNAL", code, 500);
  }
}
