export const runtime = "nodejs";
import { getSupportedCurrencies } from "@/lib/coingecko/client";
import { errorResponse } from "@/lib/security/headers";

export async function GET() {
  try {
    const currencies = await getSupportedCurrencies();
    return Response.json({ currencies });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    return errorResponse("CG_ERROR", msg, 502);
  }
}
