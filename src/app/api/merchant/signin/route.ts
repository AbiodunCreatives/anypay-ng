export const runtime = "nodejs";
import { startSignin } from "@/lib/merchants/service";
import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function POST(req: Request) {
  if (hasForeignOrigin(req)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  if (!checkRateLimit(`signin:${getClientIp(req)}`, 10).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  const body = (await req.json().catch(() => null)) as { contact?: string } | null;
  try {
    return Response.json(await startSignin({ contact: String(body?.contact ?? "") }));
  } catch (e) {
    const code = e instanceof Error ? e.message : "INTERNAL";
    if (code === "INVALID_CONTACT") return errorResponse(code, undefined, 422);
    if (code === "NO_ACCOUNT") return errorResponse(code, undefined, 404);
    return errorResponse("INTERNAL", undefined, 500);
  }
}
