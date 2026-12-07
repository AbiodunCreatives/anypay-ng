export const runtime = "nodejs";
import { listMerchantPayments, isDemoAuth, paySlugFor } from "@/lib/merchants/service";
import { toPublicMerchant } from "@/lib/merchants/types";
import { summarize } from "@/lib/merchants/summary";
import { refreshPayout } from "@/lib/payouts/service";
import { isDemoPayouts } from "@/lib/payouts";
import { requireMerchant } from "../guard";

export async function GET(req: Request) {
  const m = await requireMerchant(req);
  if (m instanceof Response) return m;
  const payments = await Promise.all((await listMerchantPayments(m.id)).map(refreshPayout));
  return Response.json({
    merchant: { ...toPublicMerchant(m), paySlug: paySlugFor(m) },
    demo: isDemoPayouts() || isDemoAuth(),
    demoPayouts: isDemoPayouts(),
    ...summarize(payments, Date.now()),
  });
}
