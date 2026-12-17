export const runtime = "nodejs";
import { getCheckoutTokens } from "@/lib/payments/service";
import { errorResponse, hasForeignOrigin, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

/** PAJ-supported tokens the buyer can pay with. No wallet connection needed. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);
  if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);

  const rl = checkRateLimit(`tokens:${getClientIp(request)}`, 20);
  if (!rl.ok) return errorResponse("RATE_LIMITED", undefined, 429);

  try {
    const tokens = await getCheckoutTokens(id);
    return Response.json({ tokens });
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "PAYMENT_NOT_FOUND") return errorResponse(code, undefined, 404);
    if (code === "PAYMENT_EXPIRED") return errorResponse(code, undefined, 410);
    console.error("getCheckoutTokens error", e);
    return errorResponse("INTERNAL", code, 500);
  }
}
