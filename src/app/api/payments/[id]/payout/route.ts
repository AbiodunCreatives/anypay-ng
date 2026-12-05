export const runtime = "nodejs";
import { getStore } from "@/lib/payments/store";
import { toPublicPayout } from "@/lib/payments/publicPayout";
import { refreshPayout } from "@/lib/payouts/service";
import { errorResponse, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

/** Public, read-only: where the naira payout for a verified payment is. No bank details beyond bank name + last 4. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);
  if (!checkRateLimit(`payout:${getClientIp(req)}`, 120).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  const payment = await (await getStore()).getPayment(id);
  if (!payment) return errorResponse("PAYMENT_NOT_FOUND", undefined, 404);
  const p = await refreshPayout(payment);
  return Response.json({ payout: p.payout ? toPublicPayout(p.payout) : null });
}
