import "server-only";
import type { PaymentStore } from "./interface";

let _store: PaymentStore | null = null;

/**
 * Shared storage for merchants (and slug lookups), payments, attempts, sign-in codes, sessions and rate limits.
 * Production uses Upstash Redis and refuses anything else: serverless instances share no memory or disk.
 * PAYMENTS_STORE=memory is for tests, PAYMENTS_STORE=file for single-process local dev.
 */
export async function getStore(): Promise<PaymentStore> {
  if (_store) return _store;

  const isProd = process.env.NODE_ENV === "production";
  const mode = process.env.PAYMENTS_STORE ?? (isProd ? "redis" : "file");

  if (isProd && mode !== "redis") {
    throw new Error(`PAYMENTS_STORE=${mode} is not allowed in production: set PAYMENTS_STORE=redis with UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN`);
  }

  if (mode === "redis") {
    const { RedisStore } = await import("./redis");
    _store = new RedisStore();
  } else if (mode === "memory") {
    const { MemoryStore } = await import("./memory");
    _store = new MemoryStore();
  } else if (mode === "file") {
    const { FileStore } = await import("./file");
    _store = new FileStore();
  } else {
    throw new Error(`Unknown PAYMENTS_STORE=${mode} (use redis, memory or file)`);
  }
  return _store;
}

export type { PaymentStore } from "./interface";
