export const runtime = "nodejs";
import { z } from "zod";
import { getMerchantBySlug } from "@/lib/merchants/service";
import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { createForMerchant } from "@/lib/payments/createForMerchant";

const Schema = z.object({ fiatAmount: z.string().min(1).max(20) }).strict();

/**
 * Buyer-initiated payment from a shop's static QR page (/p/[slug]). Public by design, but narrow: the shop is
 * resolved from its slug, the amount is the only input, and the payment always settles to that shop's bank.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug.toLowerCase())) return errorResponse("NOT_FOUND", undefined, 404);

  const ip = getClientIp(request);
  if (!checkRateLimit(`shop-payment:${ip}`, 10).ok) return errorResponse("RATE_LIMITED", undefined, 429);

  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.length > 100) return errorResponse("MISSING_IDEMPOTENCY_KEY");

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("INVALID_JSON"); }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", parsed.error.message);

  const merchant = await getMerchantBySlug(slug.toLowerCase());
  if (!merchant) return errorResponse("NOT_FOUND", undefined, 404);
  if (!merchant.bankCode || !merchant.accountNumber) return errorResponse("BANK_REQUIRED", undefined, 409);

  return createForMerchant(merchant, { fiatAmount: parsed.data.fiatAmount, idempotencyKey: `shop:${idempotencyKey}` });
}
