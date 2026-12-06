import { getMerchantBySlug, toPublicMerchant } from "@/lib/merchants/service";
import { errorResponse } from "@/lib/security/headers";

export const runtime = "nodejs";

/** Public merchant profile — no auth needed. Used by the buyer-facing /p/[slug] page. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const merchant = await getMerchantBySlug(slug.toLowerCase());
  if (!merchant) return errorResponse("NOT_FOUND", undefined, 404);
  return Response.json({ merchant: toPublicMerchant(merchant) });
}
