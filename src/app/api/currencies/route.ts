export const runtime = "nodejs";
import { getSupportedCurrencies } from "@/lib/coingecko/client";
import { errorResponse } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function GET(req: Request) {
  if (!checkRateLimit(`currencies:${getClientIp(req)}`, 30).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  try {
    const currencies = await getSupportedCurrencies();
    return Response.json({ currencies });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    return errorResponse("CG_ERROR", msg, 502);
  }
}
