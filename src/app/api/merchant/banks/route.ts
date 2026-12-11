export const runtime = "nodejs";
import { getPayouts } from "@/lib/payouts";
import { errorResponse } from "@/lib/security/headers";
import { requireMerchant } from "../guard";

export async function GET(req: Request) {
  const m = await requireMerchant(req);
  if (m instanceof Response) return m;
  try {
    return Response.json({ banks: await getPayouts().getBanks() });
  } catch (e) {
    console.error("[banks] PAJ bank list failed", e instanceof Error ? e.message : e);
    return errorResponse("ACCOUNT_UNAVAILABLE", undefined, 503);
  }
}
