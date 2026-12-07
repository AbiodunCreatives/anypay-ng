export const runtime = "nodejs";
import { getPayouts } from "@/lib/payouts";
import { requireMerchant } from "../guard";

export async function GET(req: Request) {
  const m = await requireMerchant(req);
  if (m instanceof Response) return m;
  const p = getPayouts();
  return Response.json({ banks: await p.getBanks(), demo: p.mode === "mock" });
}
