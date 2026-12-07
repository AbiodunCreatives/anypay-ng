export const runtime = "nodejs";
import { getPaymentStatus } from "@/lib/payments/service";
import { errorResponse, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);

  if (!checkRateLimit(`status:${getClientIp(req)}`, 120).ok) return errorResponse("RATE_LIMITED", undefined, 429);

  try {
    const result = await getPaymentStatus(id);
    return Response.json(result);
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "PAYMENT_NOT_FOUND") return errorResponse(code, undefined, 404);
    console.error("getPaymentStatus error", e);
    return errorResponse("INTERNAL", code, 500);
  }
}
