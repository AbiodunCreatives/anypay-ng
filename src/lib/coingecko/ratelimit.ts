/**
 * Token bucket rate limiter for CoinGecko API requests.
 * Budget: 400 req/min (80% of 500 Analyst limit).
 */

const CAPACITY = 400;
const REFILL_RATE = 400 / 60; // tokens per second

let tokens = CAPACITY;
let lastRefill = Date.now();

function refill() {
  const now = Date.now();
  const elapsed = (now - lastRefill) / 1000;
  tokens = Math.min(CAPACITY, tokens + elapsed * REFILL_RATE);
  lastRefill = now;
}

export async function acquireToken(): Promise<void> {
  refill();
  if (tokens >= 1) {
    tokens -= 1;
    return;
  }
  // Wait until a token is available
  const waitMs = Math.ceil((1 - tokens) / REFILL_RATE * 1000);
  await new Promise((r) => setTimeout(r, waitMs));
  tokens -= 1;
}

/** Backoff: 500ms, 1s, 2s + jitter (up to 200ms) */
export function backoffMs(attempt: number): number {
  const base = [500, 1000, 2000][Math.min(attempt, 2)];
  return base + Math.floor(Math.random() * 200);
}
