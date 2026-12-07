export const runtime = "nodejs";
import { startSignup } from "@/lib/merchants/service";
import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function POST(req: Request) {
  if (hasForeignOrigin(req)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  if (!checkRateLimit(`signup:${getClientIp(req)}`, 10).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  const body = (await req.json().catch(() => null)) as { businessName?: string; contact?: string } | null;
  try {
    return Response.json(await startSignup({ businessName: String(body?.businessName ?? ""), contact: String(body?.contact ?? "") }));
  } catch (e) {
    const code = e instanceof Error ? e.message : "INTERNAL";
    return errorResponse(code === "INVALID_BUSINESS_NAME" || code === "INVALID_CONTACT" ? code : "INTERNAL", undefined, code === "INTERNAL" ? 500 : 422);
  }
}
