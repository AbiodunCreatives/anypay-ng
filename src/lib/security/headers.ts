/**
 * Browser-sent cross-site POSTs carry an Origin header. Reject any whose host is not this deployment
 * (the Host header or APP_ORIGIN). Requests without Origin (curl, server-to-server, tests) pass; they
 * are covered by rate limits and the per-payment ids/signature checks.
 */
export function hasForeignOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try { originHost = new URL(origin).host; } catch { return true; }
  const allowed = new Set<string>();
  const host = request.headers.get("host");
  if (host) allowed.add(host);
  try { if (process.env.APP_ORIGIN) allowed.add(new URL(process.env.APP_ORIGIN).host); } catch { /* ignore bad APP_ORIGIN */ }
  return !allowed.has(originHost);
}

/** Standard JSON error response */
export function errorResponse(code: string, detail?: string, status = 400): Response {
  return Response.json({ error: { code, detail } }, { status });
}

/** Payment ID format: nanoid(22) = URL-safe base64 chars only */
export const PAYMENT_ID_RE = /^[A-Za-z0-9_-]{22}$/;
