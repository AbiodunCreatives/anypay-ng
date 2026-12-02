import { timingSafeEqual } from "node:crypto";

/** Verifies the admin token using timing-safe comparison */
export function verifyAdminToken(provided: string | null): boolean {
  const expected = process.env.MERCHANT_ADMIN_TOKEN;
  if (!expected || !provided) return false;
  try {
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Standard JSON error response */
export function errorResponse(code: string, detail?: string, status = 400): Response {
  return Response.json({ error: { code, detail } }, { status });
}

/** Payment ID format: nanoid(22) = URL-safe base64 chars only */
export const PAYMENT_ID_RE = /^[A-Za-z0-9_-]{22}$/;
