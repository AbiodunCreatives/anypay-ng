export const runtime = "nodejs";
import { verifySignup, sessionCookie } from "@/lib/merchants/service";
import { toPublicMerchant } from "@/lib/merchants/types";
import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function POST(req: Request) {
  if (hasForeignOrigin(req)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  if (!checkRateLimit(`verify:${getClientIp(req)}`, 20).ok) return errorResponse("RATE_LIMITED", undefined, 429);
  const body = (await req.json().catch(() => null)) as { contact?: string; code?: string; businessName?: string } | null;
  try {
    const { merchant, token } = await verifySignup({ contact: String(body?.contact ?? ""), code: String(body?.code ?? ""), businessName: body?.businessName });
    return new Response(JSON.stringify({ merchant: toPublicMerchant(merchant) }), {
      headers: { "content-type": "application/json", "set-cookie": sessionCookie(token) },
    });
  } catch (e) {
    const code = e instanceof Error ? e.message : "INTERNAL";
    const known = ["INVALID_CONTACT", "CODE_EXPIRED", "CODE_WRONG"];
    if (!known.includes(code)) console.error("[auth] verify failed", code);
    return errorResponse(known.includes(code) ? code : "INTERNAL", undefined, known.includes(code) ? 422 : 500);
  }
}
