import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { merchantFromRequest } from "@/lib/merchants/service";
import type { Merchant } from "@/lib/merchants/types";

/** Common checks for merchant routes: same-origin for writes, rate limit, signed-in merchant. */
export async function requireMerchant(req: Request, opts: { write?: boolean; limit?: number } = {}): Promise<Merchant | Response> {
  if (opts.write && hasForeignOrigin(req)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  if (!checkRateLimit(`merchant:${getClientIp(req)}`, opts.limit ?? 120).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  const m = await merchantFromRequest(req);
  return m ?? errorResponse("UNAUTHORIZED", undefined, 401);
}
