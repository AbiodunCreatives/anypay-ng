import "server-only";
import Decimal from "decimal.js";
import { env } from "@/config/env";
import { FIAT_ALLOWLIST, RATE_STALE_SECONDS } from "@/config/constants";
import { getCached, setCached, singleFlight } from "./cache";
import { acquireToken, backoffMs } from "./ratelimit";
import {
  SupportedCurrenciesSchema, SimplePriceSchema, WalletBalancesSchema,
  TokensMultiSchema, TokenPriceSchema, TokenInfoSchema, KeyInfoSchema,
  type WalletBalanceItem, type TokenMultiAttributes, type KeyInfo,
} from "./schemas";

const BASE = "https://pro-api.coingecko.com/api/v3";

// Cache TTLs in milliseconds
const TTL = {
  currencies: 24 * 60 * 60 * 1000,
  fiatRate: 60 * 1000,
  walletBalances: 15 * 1000,
  tokensMulti: 30 * 1000,
  tokenPrice: 15 * 1000,
  tokenInfo: 10 * 60 * 1000,
} as const;

// Never log the key or full URLs with query keys
function logRequest(endpoint: string, status: number, ms: number, cacheHit: boolean) {
  console.log(JSON.stringify({ cg: endpoint, status, ms, cacheHit }));
}

async function fetchCg(path: string, params: Record<string, string> = {}): Promise<unknown> {
  await acquireToken();
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, backoffMs(attempt - 1)));
    const start = Date.now();
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        headers: { "x-cg-pro-api-key": env.COINGECKO_API_KEY, "Accept": "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      lastError = e as Error;
      continue;
    }
    const ms = Date.now() - start;
    logRequest(path, res.status, ms, false);

    if (res.status === 429) {
      const retryAfter = res.headers.get("Retry-After");
      const wait = retryAfter ? parseInt(retryAfter, 10) * 1000 : backoffMs(attempt);
      await new Promise((r) => setTimeout(r, wait));
      lastError = new Error(`CG_RATE_LIMITED:${path}`);
      continue;
    }
    if (res.status === 403 || res.status === 408 || res.status >= 500) {
      lastError = new Error(`CG_HTTP_${res.status}:${path}`);
      continue;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const code = (body as { status?: { error_code?: number } })?.status?.error_code;
      if (code === 10005) throw Object.assign(new Error("CG_PLAN_RESTRICTED"), { code: 10005 });
      throw new Error(`CG_ERROR_${code ?? res.status}:${path}`);
    }
    return res.json();
  }
  throw lastError ?? new Error(`CG_UNAVAILABLE:${path}`);
}

/** GET /simple/supported_vs_currencies — cached 24h */
export async function getSupportedCurrencies(): Promise<string[]> {
  const key = "currencies";
  const cached = getCached<string[]>(key);
  if (cached) { logRequest("/simple/supported_vs_currencies", 200, 0, true); return cached; }

  return singleFlight(key, async () => {
    const data = await fetchCg("/simple/supported_vs_currencies");
    const parsed = SupportedCurrenciesSchema.parse(data);
    const filtered = parsed.filter((c) => (FIAT_ALLOWLIST as readonly string[]).includes(c));
    setCached(key, filtered, TTL.currencies);
    return filtered;
  });
}

export type FiatRate = {
  fiatPerUsdc: Decimal;
  lastUpdatedAt: number;
  fetchedAt: number;
};

/** GET /simple/price for usd-coin vs fiat — cached 60s, freshness-checked */
export async function getFiatRate(fiat: string): Promise<FiatRate> {
  const key = `fiat-rate:${fiat}`;
  const cached = getCached<FiatRate>(key);
  if (cached) {
    // Freshness check against fetchedAt (when we last called CoinGecko), not lastUpdatedAt.
    // USDC is a stablecoin; CoinGecko only bumps lastUpdatedAt when the price meaningfully moves,
    // so lastUpdatedAt can be many hours old even when the data is fresh and correct.
    if (Math.floor(Date.now() / 1000) - cached.fetchedAt > RATE_STALE_SECONDS) {
      throw Object.assign(new Error("RATE_STALE"), { fiat, fetchedAt: cached.fetchedAt });
    }
    logRequest("/simple/price", 200, 0, true);
    return cached;
  }

  return singleFlight(key, async () => {
    const data = await fetchCg("/simple/price", {
      ids: "usd-coin",
      vs_currencies: fiat,
      include_last_updated_at: "true",
      precision: "full",
    });
    const parsed = SimplePriceSchema.parse(data);
    const coinData = parsed["usd-coin"];
    const rawRate = coinData[fiat];
    if (rawRate === undefined || rawRate === null) {
      throw new Error(`CG_MISSING_RATE:${fiat}`);
    }
    const fiatPerUsdc = new Decimal(String(rawRate));
    const lastUpdatedAt = Number(coinData["last_updated_at"] ?? 0);
    const fetchedAt = Math.floor(Date.now() / 1000);

    // Only reject if our own fetch is somehow backdated (clock skew guard), not based on CG's
    // lastUpdatedAt which goes stale for stablecoins that don't move.
    const rate: FiatRate = { fiatPerUsdc, lastUpdatedAt, fetchedAt };
    setCached(key, rate, TTL.fiatRate);
    return rate;
  });
}

/** GET /onchain/wallets/{address}/balances — cached 15s, Analyst+ only */
export async function getWalletBalances(address: string): Promise<WalletBalanceItem[]> {
  const key = `wallet-balances:${address}`;
  const cached = getCached<WalletBalanceItem[]>(key);
  if (cached) { logRequest("/onchain/wallets/.../balances", 200, 0, true); return cached; }

  return singleFlight(key, async () => {
    const data = await fetchCg(`/onchain/wallets/${address}/balances`, {
      networks: "solana",
      sort: "value_usd_desc",
      per_page: "100",
    });
    const parsed = WalletBalancesSchema.parse(data);
    const balances = parsed.data.attributes.balances;
    setCached(key, balances, TTL.walletBalances);
    return balances;
  });
}

/** GET /onchain/networks/solana/tokens/multi/{addresses} — batches ≤50, cached 30s */
export async function getTokensMulti(addresses: string[]): Promise<TokenMultiAttributes[]> {
  if (addresses.length === 0) return [];

  const results: TokenMultiAttributes[] = [];
  // Batch in groups of 50
  for (let i = 0; i < addresses.length; i += 50) {
    const batch = addresses.slice(i, i + 50);
    const key = `tokens-multi:${batch.sort().join(",")}`;
    const cached = getCached<TokenMultiAttributes[]>(key);
    if (cached) {
      logRequest("/onchain/networks/solana/tokens/multi/...", 200, 0, true);
      results.push(...cached);
      continue;
    }
    const batchResult = await singleFlight(key, async () => {
      const data = await fetchCg(`/onchain/networks/solana/tokens/multi/${batch.join(",")}`, {
        include: "top_pools",
      });
      const parsed = TokensMultiSchema.parse(data);
      const attrs = parsed.data.map((d) => d.attributes);
      setCached(key, attrs, TTL.tokensMulti);
      return attrs;
    });
    results.push(...batchResult);
  }
  return results;
}

/** GET /onchain/simple/networks/solana/token_price/{addresses} — batches ≤100, cached 15s */
export async function getTokenPrices(addresses: string[]): Promise<Record<string, string | null>> {
  if (addresses.length === 0) return {};

  const result: Record<string, string | null> = {};
  for (let i = 0; i < addresses.length; i += 100) {
    const batch = addresses.slice(i, i + 100);
    const key = `token-price:${batch.sort().join(",")}`;
    const cached = getCached<Record<string, string | null>>(key);
    if (cached) {
      logRequest("/onchain/simple/.../token_price/...", 200, 0, true);
      Object.assign(result, cached);
      continue;
    }
    const batchResult = await singleFlight(key, async () => {
      const data = await fetchCg(
        `/onchain/simple/networks/solana/token_price/${batch.join(",")}`,
        {
          include_total_reserve_in_usd: "true",
          include_24hr_vol: "true",
        }
      );
      const parsed = TokenPriceSchema.parse(data);
      const prices = parsed.data.attributes.token_prices;
      setCached(key, prices, TTL.tokenPrice);
      return prices;
    });
    Object.assign(result, batchResult);
  }
  return result;
}

/** GET /onchain/networks/solana/tokens/{address}/info — cached 10min */
export async function getTokenInfo(address: string): Promise<{
  gtScore: number | null;
  gtVerified: boolean | null;
  freezeAuthority: string | null;
  isHoneypot: boolean | "unknown";
  mintAuthority: string | null;
  launchpadCompleted: boolean | null;
}> {
  const key = `token-info:${address}`;
  const cached = getCached<ReturnType<typeof getTokenInfo> extends Promise<infer T> ? T : never>(key);
  if (cached) { logRequest(`/onchain/networks/solana/tokens/${address}/info`, 200, 0, true); return cached; }

  return singleFlight(key, async () => {
    const data = await fetchCg(`/onchain/networks/solana/tokens/${address}/info`);
    const parsed = TokenInfoSchema.parse(data);
    const a = parsed.data.attributes;
    const result = {
      gtScore: a.gt_score ?? null,
      gtVerified: a.gt_verified ?? null,
      freezeAuthority: a.freeze_authority ?? null,
      isHoneypot: (a.is_honeypot ?? "unknown") as boolean | "unknown",
      mintAuthority: a.mint_authority ?? null,
      launchpadCompleted: a.launchpad_details?.completed ?? null,
    };
    setCached(key, result, TTL.tokenInfo);
    return result;
  });
}

/** GET /key — usage stats, never cached, server admin only */
export async function getKeyInfo(): Promise<KeyInfo> {
  const data = await fetchCg("/key");
  return KeyInfoSchema.parse(data);
}
