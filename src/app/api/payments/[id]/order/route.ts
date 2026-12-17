export const runtime = "nodejs";
import { z } from "zod";
import { createOrder } from "@/lib/payments/service";
import { errorResponse, hasForeignOrigin, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

const BodySchema = z.object({
  /** Solana mint address of the token the buyer wants to pay with */
  mint: z.string().min(32).max(44),
});

/**
 * POST /api/payments/:id/order
 * Called by the checkout UI when the buyer selects a token.
 * Creates a PAJ offramp order and returns the exact deposit address + token amount.
 * The buyer then sends exactly that amount to that address.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);
  if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);

  const ip = getClientIp(request);
  // Per-IP cap
  if (!checkRateLimit(`order:${ip}`, 10).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  // Per-payment cap: prevent hammering the same payment with different tokens
  if (!checkRateLimit(`order-pay:${id}`, 5).ok) return errorResponse("RATE_LIMITED", undefined, 429);

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("INVALID_JSON"); }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", parsed.error.message);

  try {
    const result = await createOrder({ paymentId: id, mint: parsed.data.mint });
    return Response.json({ order: result }, { status: 201 });
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "PAYMENT_NOT_FOUND") return errorResponse(code, undefined, 404);
    if (code === "PAYMENT_EXPIRED") return errorResponse(code, undefined, 410);
    if (code === "ALREADY_PAID" || code === "PAYMENT_TERMINAL") return errorResponse(code, undefined, 409);
    if (code === "MERCHANT_REQUIRED" || code === "MERCHANT_NOT_READY") return errorResponse(code, undefined, 503);
    if (code === "TOKEN_NOT_SUPPORTED") return errorResponse(code, undefined, 422);
    console.error("createOrder error", e);
    return errorResponse("INTERNAL", code, 500);
  }
}
