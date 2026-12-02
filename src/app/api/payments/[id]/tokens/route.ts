export const runtime = "nodejs";
import { getTokenList } from "@/lib/payments/service";
import { errorResponse, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);

  const wallet = new URL(request.url).searchParams.get("wallet");
  if (!wallet) return errorResponse("MISSING_WALLET", undefined, 400);

  const ip = getClientIp(request);
  const rl = checkRateLimit(`tokens:${ip}`, 20);
  if (!rl.ok) return errorResponse("RATE_LIMITED", undefined, 429);

  try {
    const tokens = await getTokenList(id, wallet);
    return Response.json({ tokens });
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    if (code === "PAYMENT_NOT_FOUND") return errorResponse(code, undefined, 404);
    if (code === "PAYMENT_EXPIRED") return errorResponse(code, undefined, 410);
    if (code === "INVALID_WALLET_ADDRESS") return errorResponse(code, undefined, 400);
    console.error("getTokenList error", e);
    return errorResponse("INTERNAL", code, 500);
  }
}
