export const runtime = "nodejs";
import { destroySession, tokenFromRequest, sessionCookie } from "@/lib/merchants/service";
import { errorResponse, hasForeignOrigin } from "@/lib/security/headers";

export async function POST(req: Request) {
  if (hasForeignOrigin(req)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  await destroySession(tokenFromRequest(req));
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": sessionCookie("", true) } });
}
