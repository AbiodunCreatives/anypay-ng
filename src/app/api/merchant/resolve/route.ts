export const runtime = "nodejs";
import { getPayouts } from "@/lib/payouts";
import { errorResponse } from "@/lib/security/headers";
import { requireMerchant } from "../guard";

export async function POST(req: Request) {
  const m = await requireMerchant(req, { write: true, limit: 40 });
  if (m instanceof Response) return m;
  const body = (await req.json().catch(() => null)) as { bankCode?: string; accountNumber?: string } | null;
  const bankCode = String(body?.bankCode ?? ""), accountNumber = String(body?.accountNumber ?? "");
  if (!/^\d{3,6}$/.test(bankCode) || !/^\d{10}$/.test(accountNumber)) return errorResponse("INVALID_INPUT", undefined, 422);
  try {
    const r = await getPayouts().resolveAccount({ bankCode, accountNumber });
    return r.ok ? Response.json({ accountName: r.accountName }) : errorResponse(`ACCOUNT_${r.code}`, undefined, r.code === "UNAVAILABLE" ? 503 : 404);
  } catch {
    return errorResponse("ACCOUNT_UNAVAILABLE", undefined, 503);
  }
}
