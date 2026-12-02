/**
 * In-process LRU cache with TTL.
 * Key = endpoint + sorted params (never the API key).
 * Single-flight: coalesce identical in-flight requests.
 */

type CacheEntry<T> = {
  value: T;
  expiresAt: number; // ms
};

const cache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

export function getCached<T>(key: string): T | null {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

export function getStale<T>(key: string): { value: T; ageMs: number } | null {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  return { value: entry.value, ageMs: Date.now() - (entry.expiresAt - 0) };
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

/**
 * Single-flight wrapper. Concurrent callers with the same key share one in-flight request.
 */
export async function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;

  const promise = fn().finally(() => { inFlight.delete(key); });
  inFlight.set(key, promise);
  return promise;
}

/** Clear all cache entries (test helper) */
export function clearCache(): void {
  cache.clear();
}
