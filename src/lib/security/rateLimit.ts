/**
 * Simple in-process per-IP rate limiter.
 * For production on Vercel (stateless), pair this with an Upstash Redis rate limiter.
 */

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();

export function checkRateLimit(key: string, maxPerMin: number): { ok: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const existing = windows.get(key);

  if (!existing || now > existing.resetAt) {
    windows.set(key, { count: 1, resetAt: now + 60_000 });
    return { ok: true };
  }

  if (existing.count >= maxPerMin) {
    const retryAfterSeconds = Math.ceil((existing.resetAt - now) / 1000);
    return { ok: false, retryAfterSeconds };
  }

  existing.count++;
  return { ok: true };
}

/** Extract IP from Next.js request headers */
export function getClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown"
  );
}
