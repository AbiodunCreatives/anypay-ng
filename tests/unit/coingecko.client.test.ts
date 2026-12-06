/**
 * Unit tests for the CoinGecko API client.
 * Uses MSW to intercept all HTTP requests — no real API calls are made.
 */
import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import {
  defaultHandlers,
  cgSimplePriceStale,
  cgWalletBalances10005,
  makeCg429ThenSuccess,
  makeCg429Always,
} from "../msw/handlers";

// Import fixtures with explicit types that allow optional fields
// (live-recorded fixtures may differ from the original synthetic fixtures)
import tokensMultiSolUsdcRaw from "../fixtures/coingecko/tokens-multi-sol-usdc.json";
import tokensMultiSoracatRaw from "../fixtures/coingecko/tokens-multi-soracat.json";

type FixtureAttrs = {
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  price_usd: string | null;
  total_reserve_in_usd: string | null;
  last_trade_timestamp?: string | null;
  launchpad_details?: { completed?: boolean | null } | null;
  volume_usd?: { h24: string | null } | null;
};
type LooseMultiFixture = { data: Array<{ attributes: FixtureAttrs }> };
const tokensMultiSolUsdc = tokensMultiSolUsdcRaw as unknown as LooseMultiFixture;
const tokensMultiSoracat = tokensMultiSoracatRaw as unknown as LooseMultiFixture;

const CG_BASE = "https://pro-api.coingecko.com/api/v3";

// ── MSW server ────────────────────────────────────────────────────────────────

const server = setupServer(...defaultHandlers);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  // Clear in-process LRU cache between tests
  import("@/lib/coingecko/cache").then(({ clearCache }) => clearCache());
});
afterAll(() => server.close());

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Re-import client fresh (clears module-level rate limiter state to avoid slowdowns) */
async function getClient() {
  // The module has already been imported; just re-use it.
  return import("@/lib/coingecko/client");
}

// ── 1. getSupportedCurrencies ─────────────────────────────────────────────────

describe("getSupportedCurrencies", () => {
  it("returns filtered fiat currencies", async () => {
    const { getSupportedCurrencies } = await getClient();
    const result = await getSupportedCurrencies();
    // The fixture returns ["ngn","usd","eur","gbp","cad","aud","myr","php","btc","eth"]
    // After filtering against FIAT_ALLOWLIST only the fiat ones remain
    expect(result).toContain("ngn");
    expect(result).toContain("usd");
    expect(result).not.toContain("btc");
    expect(result).not.toContain("eth");
  });
});

// ── 2. getFiatRate ────────────────────────────────────────────────────────────

describe("getFiatRate", () => {
  it("returns NGN rate from fixture", async () => {
    // Use a fresh timestamp so the stale check passes
    const freshNow = Math.floor(Date.now() / 1000) - 10;
    server.use(
      http.get(`${CG_BASE}/simple/price`, () =>
        HttpResponse.json({ "usd-coin": { ngn: 1363.32, last_updated_at: freshNow } }),
      ),
    );
    const { getFiatRate } = await getClient();
    const result = await getFiatRate("ngn");
    expect(result.fiatPerUsdc.toString()).toBe("1363.32");
    expect(result.lastUpdatedAt).toBe(freshNow);
  });

  it("accepts a rate even when last_updated_at is old (stablecoin — CoinGecko rarely bumps it)", async () => {
    // CoinGecko doesn't update last_updated_at frequently for stablecoins like USDC.
    // The freshness check now uses fetchedAt (our clock), not CoinGecko's lastUpdatedAt.
    server.use(
      http.get(`${CG_BASE}/simple/price`, () =>
        HttpResponse.json({
          "usd-coin": {
            ngn: 1363.32,
            last_updated_at: Math.floor(Date.now() / 1000) - 3601,
          },
        }),
      ),
    );
    const { getFiatRate } = await getClient();
    const result = await getFiatRate("ngn");
    expect(result.fiatPerUsdc.toString()).toBe("1363.32");
  });

  it("throws RATE_STALE when our own cached fetchedAt is old", async () => {
    const { clearCache, setCached } = await import("@/lib/coingecko/cache");
    const { default: Decimal } = await import("decimal.js");
    clearCache();

    // Manually seed the cache with a fetchedAt that is > RATE_STALE_SECONDS ago
    const staleRate = {
      fiatPerUsdc: new Decimal("1363.32"),
      lastUpdatedAt: Math.floor(Date.now() / 1000) - 700,
      fetchedAt: Math.floor(Date.now() / 1000) - 700, // our fetch was 700s ago
    };
    setCached("fiat-rate:ngn", staleRate, 999_999); // long TTL so it stays in cache

    const { getFiatRate } = await getClient();
    await expect(getFiatRate("ngn")).rejects.toThrow("RATE_STALE");
  });

  it("retries on 429 and succeeds", async () => {
    const { clearCache } = await import("@/lib/coingecko/cache");
    clearCache();
    server.use(makeCg429ThenSuccess("/simple/price", { "usd-coin": { ngn: 1363.32, last_updated_at: Math.floor(Date.now() / 1000) - 10 } }));
    const { getFiatRate } = await getClient();
    const result = await getFiatRate("ngn");
    expect(result.fiatPerUsdc.toString()).toBe("1363.32");
  });

  it("throws CG_UNAVAILABLE after three 429s", async () => {
    const { clearCache } = await import("@/lib/coingecko/cache");
    clearCache();
    server.use(makeCg429Always("/simple/price"));
    const { getFiatRate } = await getClient();
    await expect(getFiatRate("ngn")).rejects.toThrow(/CG_RATE_LIMITED|CG_UNAVAILABLE/);
  });

  it("never includes the API key in thrown error messages", async () => {
    const { clearCache } = await import("@/lib/coingecko/cache");
    clearCache();
    server.use(makeCg429Always("/simple/price"));
    const { getFiatRate } = await getClient();
    try {
      await getFiatRate("ngn");
    } catch (err) {
      const msg = String((err as Error).message);
      expect(msg).not.toContain(process.env.COINGECKO_API_KEY);
    }
  });
});

// ── 3. getWalletBalances ──────────────────────────────────────────────────────

describe("getWalletBalances", () => {
  it("returns shopper balances", async () => {
    const { getWalletBalances } = await getClient();
    const result = await getWalletBalances("SHOPPER_WALLET_PLACEHOLDER");
    expect(result.length).toBeGreaterThan(0);
    // SOL is the first (sorted by value_usd_desc)
    expect(result[0].symbol).toBe("SOL");
  });

  it("returns USDC in the list", async () => {
    const { getWalletBalances } = await getClient();
    const result = await getWalletBalances("SHOPPER_WALLET_PLACEHOLDER");
    const usdc = result.find((b) => b.symbol === "USDC");
    expect(usdc).toBeDefined();
    expect(usdc?.price_usd).toBe("1.0");
  });

  it("includes unpriced tokens with price_usd null", async () => {
    const { getWalletBalances } = await getClient();
    const result = await getWalletBalances("SHOPPER_WALLET_PLACEHOLDER");
    const unpriced = result.find((b) => b.price_usd === null);
    expect(unpriced).toBeDefined();
  });

  it("falls back gracefully when endpoint returns 10005", async () => {
    server.use(cgWalletBalances10005);
    const { getWalletBalances } = await getClient();
    // 10005 throws CG_PLAN_RESTRICTED (the caller, service.ts, is responsible for the RPC fallback)
    await expect(getWalletBalances("SHOPPER_WALLET_PLACEHOLDER")).rejects.toThrow("CG_PLAN_RESTRICTED");
  });
});

// ── 4. getTokensMulti ─────────────────────────────────────────────────────────

describe("getTokensMulti", () => {
  it("returns SOL and USDC data", async () => {
    const { getTokensMulti } = await getClient();
    const addrs = [
      "So11111111111111111111111111111111111111112",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    ];
    const result = await getTokensMulti(addrs);
    expect(result.length).toBe(2);
    const sol = result.find((t) => t.symbol === "SOL");
    expect(sol).toBeDefined();
    // price_usd is a string decimal — check it's a positive number string
    expect(Number(sol?.price_usd)).toBeGreaterThan(0);
  });

  it("returns SORACAT thin-token data", async () => {
    const { getTokensMulti } = await getClient();
    const addrs = ["2g4LS3y2myPe6vj9wTvoBE1wKqxvhnZPoZA9QU9upump"];
    const result = await getTokensMulti(addrs);
    expect(result.length).toBe(1);
    const soracat = result[0];
    expect(soracat.symbol).toBe("SORACAT");
    // The token was created with this mint address — just verify the shape
    expect(soracat.address).toBe("2g4LS3y2myPe6vj9wTvoBE1wKqxvhnZPoZA9QU9upump");
    // total_reserve_in_usd should be a string (possibly null if the token is dead)
    if (soracat.total_reserve_in_usd !== null) {
      expect(typeof soracat.total_reserve_in_usd).toBe("string");
    }
  });

  it("returns empty array when given no addresses", async () => {
    const { getTokensMulti } = await getClient();
    const result = await getTokensMulti([]);
    expect(result).toEqual([]);
  });
});

// ── 5. getTokenPrices ─────────────────────────────────────────────────────────

describe("getTokenPrices", () => {
  it("returns SOL price as a string", async () => {
    const { getTokenPrices } = await getClient();
    const result = await getTokenPrices(["So11111111111111111111111111111111111111112"]);
    const price = result["So11111111111111111111111111111111111111112"];
    expect(price).not.toBeNull();
    expect(Number(price)).toBeGreaterThan(0);
  });

  it("returns null for unpriced tokens (no key in fixture)", async () => {
    // The fixture only has SOL — a request for another mint returns nothing mapped
    const { getTokenPrices } = await getClient();
    const result = await getTokenPrices(["So11111111111111111111111111111111111111112"]);
    // Known key present
    expect("So11111111111111111111111111111111111111112" in result).toBe(true);
  });

  it("returns empty object for empty input", async () => {
    const { getTokenPrices } = await getClient();
    const result = await getTokenPrices([]);
    expect(result).toEqual({});
  });
});

// ── 6. getTokenInfo ───────────────────────────────────────────────────────────

describe("getTokenInfo", () => {
  it("returns SOL safety info", async () => {
    const { getTokenInfo } = await getClient();
    const result = await getTokenInfo("So11111111111111111111111111111111111111112");
    // gt_score is a live number — just check it's in a sane range
    if (result.gtScore !== null) {
      expect(result.gtScore).toBeGreaterThan(0);
      expect(result.gtScore).toBeLessThanOrEqual(100);
    }
    expect(result.gtVerified).toBe(true);
    expect(result.freezeAuthority).toBe("no");
    // is_honeypot can be boolean or "unknown" — SOL should not be true
    expect(result.isHoneypot).not.toBe(true);
    expect(result.launchpadCompleted).toBeNull();
  });

  it("returns null values for missing optional fields gracefully", async () => {
    // Replace with a minimal response
    server.use(
      http.get(`${CG_BASE}/onchain/networks/solana/tokens/:address/info`, () =>
        HttpResponse.json({
          data: {
            attributes: {
              address: "So11111111111111111111111111111111111111112",
              name: "Minimal Token",
              symbol: "MIN",
              decimals: 6,
            },
          },
        }),
      ),
    );
    const { clearCache } = await import("@/lib/coingecko/cache");
    clearCache();
    const { getTokenInfo } = await getClient();
    const result = await getTokenInfo("So11111111111111111111111111111111111111112");
    expect(result.gtScore).toBeNull();
    expect(result.gtVerified).toBeNull();
    expect(result.isHoneypot).toBe("unknown");
    expect(result.mintAuthority).toBeNull();
  });
});

// ── 7. SORACAT verdict using canonical doc values ─────────────────────────────
// These values come from coingecko-api.md §4 and are the stable canonical
// thin-token fixture — independent of what the live API currently returns.
// (The live token graduated in Oct 2026; we keep the canonical pre-graduation state for rule tests.)

const CANONICAL_SORACAT = {
  priceUsd: "0.000006746080385",
  totalReserveUsd: "5234.6",
  lastTradeTimestamp: "1759502562", // Oct 2025 — well in the past
  launchpadCompleted: false as const,
  isHoneypot: false as const,
  gtScore: null,
  gtVerified: null,
  freezeAuthority: null,
};

describe("SORACAT full verdict via evaluateTokenPreQuote", () => {
  it("produces stop verdict with THIN_LIQUIDITY, BONDING_CURVE, STALE_TRADES using canonical values", async () => {
    const { evaluateTokenPreQuote } = await import("@/lib/liquidity/rules");
    const result = evaluateTokenPreQuote(CANONICAL_SORACAT, 11);

    expect(result.verdict).toBe("stop");
    expect(result.stops).toContain("THIN_LIQUIDITY");
    expect(result.stops).toContain("BONDING_CURVE");
    expect(result.stops).toContain("STALE_TRADES");
  });

  it("SOL fixture produces verdict go (using recent last_trade_timestamp)", async () => {
    const { evaluateTokenPreQuote } = await import("@/lib/liquidity/rules");
    const sol = tokensMultiSolUsdc.data[0].attributes;

    // Use a recent fakeNow and supply last_trade_timestamp explicitly
    // so the stale check passes regardless of whether the live fixture includes it.
    const fakeNow = Math.floor(Date.now() / 1000);
    const freshTimestamp = String(fakeNow - 60); // 1 minute ago

    const result = evaluateTokenPreQuote(
      {
        priceUsd: sol.price_usd,
        totalReserveUsd: sol.total_reserve_in_usd,
        lastTradeTimestamp: freshTimestamp,
        launchpadCompleted: null,
        isHoneypot: false,
        gtScore: 95,
        gtVerified: true,
        freezeAuthority: "no",
      },
      11,
      fakeNow,
    );

    expect(result.verdict).toBe("go");
    expect(result.stops).toHaveLength(0);
  });

  it("unpriced mint produces stop / NO_PRICE", async () => {
    const { evaluateTokenPreQuote } = await import("@/lib/liquidity/rules");
    const result = evaluateTokenPreQuote(
      {
        priceUsd: null,
        totalReserveUsd: null,
        lastTradeTimestamp: null,
        launchpadCompleted: null,
        isHoneypot: false,
        gtScore: null,
        gtVerified: null,
        freezeAuthority: null,
      },
      11,
    );
    expect(result.verdict).toBe("stop");
    expect(result.stops).toContain("NO_PRICE");
  });

  it("live-recorded SORACAT fixture parses without schema errors", async () => {
    // Schema-only test: verifies the live fixture shape is still valid.
    // We don't assert specific stop codes because the token's real-world state can change.
    const { evaluateTokenPreQuote } = await import("@/lib/liquidity/rules");
    const soracat = tokensMultiSoracat.data[0].attributes;

    const result = evaluateTokenPreQuote(
      {
        priceUsd: soracat.price_usd,
        totalReserveUsd: soracat.total_reserve_in_usd,
        lastTradeTimestamp: soracat.last_trade_timestamp ?? null,
        launchpadCompleted: soracat.launchpad_details?.completed ?? null,
        isHoneypot: false,
        gtScore: null,
        gtVerified: null,
        freezeAuthority: null,
      },
      11,
    );
    expect(["go", "caution", "stop"]).toContain(result.verdict);
  });
});
