export const runtime = "nodejs";
import { saveBank } from "@/lib/merchants/service";
import { toPublicMerchant } from "@/lib/merchants/types";
import { errorResponse } from "@/lib/security/headers";
import { requireMerchant } from "../guard";

/** Saves the payout account. The server re-resolves the account itself; the browser's "verified" tick is never trusted. */
export async function POST(req: Request) {
  const m = await requireMerchant(req, { write: true, limit: 20 });
  if (m instanceof Response) return m;
  const body = (await req.json().catch(() => null)) as { bankCode?: string; accountNumber?: string } | null;
  const bankCode = String(body?.bankCode ?? ""), accountNumber = String(body?.accountNumber ?? "");
  if (!/^\d{3,6}$/.test(bankCode) || !/^\d{10}$/.test(accountNumber)) return errorResponse("INVALID_INPUT", undefined, 422);
  try {
    return Response.json({ merchant: toPublicMerchant(await saveBank(m, { bankCode, accountNumber })) });
  } catch (e) {
    const code = e instanceof Error ? e.message : "INTERNAL";
    if (code.startsWith("ACCOUNT_")) return errorResponse(code, undefined, code === "ACCOUNT_UNAVAILABLE" ? 503 : 404);
    return errorResponse("INTERNAL", undefined, 500);
  }
}
