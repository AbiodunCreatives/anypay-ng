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
    if (["INVALID_BUSINESS_NAME", "INVALID_CONTACT", "EMAIL_ONLY"].includes(code)) return errorResponse(code, undefined, 422);
    if (code === "NO_ACCOUNT") return errorResponse(code, undefined, 404);
    if (code === "RATE_LIMITED") return errorResponse(code, undefined, 429);
    if (code === "EMAIL_NOT_CONFIGURED" || code === "EMAIL_SEND_FAILED") return errorResponse(code, undefined, 503);
    console.error("[auth] sending sign-in code failed", code);
    return errorResponse("INTERNAL", undefined, 500);
  }
}
