/**
 * MSW request handlers for unit and integration tests.
 * Handlers for the CoinGecko Pro API, Jupiter Swap V2 API and (fake) PAJ Cash v2 API.
 * No real API key is used — env vars are set to "test-key" in vitest.setup.ts.
 */
import { http, HttpResponse } from "msw";
import simplePriceNgn from "../fixtures/coingecko/simple-price-ngn.json";
import simplePriceStale from "../fixtures/coingecko/simple-price-stale.json";
import walletBalancesShopper from "../fixtures/coingecko/wallet-balances-shopper.json";
import tokensMultiSolUsdc from "../fixtures/coingecko/tokens-multi-sol-usdc.json";
import tokensMultiSoracat from "../fixtures/coingecko/tokens-multi-soracat.json";
import tokenPriceSol from "../fixtures/coingecko/token-price-sol.json";
import tokenInfoSol from "../fixtures/coingecko/token-info-sol.json";
import error429 from "../fixtures/coingecko/error-429.json";
import error10005 from "../fixtures/coingecko/error-10005.json";
import jupiterBuildSolUsdc from "../fixtures/jupiter/build-sol-usdc.json";
import jupiterNoRoute from "../fixtures/jupiter/build-no-route-400.json";
import { pajHandlers } from "./paj";

const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const JUP_BASE = "https://api.jup.ag/swap/v2";

// ── CoinGecko ─────────────────────────────────────────────────────────────────

/** GET /simple/supported_vs_currencies */
export const cgSupportedCurrencies = http.get(
  `${CG_BASE}/simple/supported_vs_currencies`,
  () => HttpResponse.json(["ngn", "usd", "eur", "gbp", "cad", "aud", "myr", "php", "btc", "eth"]),
);

/** GET /simple/price — NGN (normal, fresh) — always returns a timestamp 10s in the past */
export const cgSimplePriceNgn = http.get(
  `${CG_BASE}/simple/price`,
  () =>
    HttpResponse.json({
      "usd-coin": {
        ngn: 1363.32,
        last_updated_at: Math.floor(Date.now() / 1000) - 10,
      },
    }),
);

/** GET /simple/price — stale (force via vs_currencies=stale in tests) */
export const cgSimplePriceStale = http.get(
  `${CG_BASE}/simple/price`,
  () => HttpResponse.json(simplePriceStale),
);

/** GET /onchain/wallets/:address/balances */
export const cgWalletBalances = http.get(
  `${CG_BASE}/onchain/wallets/:address/balances`,
  () => HttpResponse.json(walletBalancesShopper),
);

/** GET /onchain/wallets/:address/balances — returns 10005 plan-restricted */
export const cgWalletBalances10005 = http.get(
  `${CG_BASE}/onchain/wallets/:address/balances`,
  () =>
    // HTTP 402 so the client reaches the JSON-body parsing branch (403 is short-circuited as CG_HTTP_403)
    HttpResponse.json(error10005, {
      status: 402,
      headers: { "Content-Type": "application/json" },
    }),
);

/** GET /onchain/networks/solana/tokens/multi/:addresses — SOL + USDC */
export const cgTokensMultiSolUsdc = http.get(
  `${CG_BASE}/onchain/networks/solana/tokens/multi/:addresses`,
  ({ params }) => {
    const addrs = (params.addresses as string).split(",");
    // If the request contains the SORACAT address, return SORACAT fixture
    const SORACAT = "2g4LS3y2myPe6vj9wTvoBE1wKqxvhnZPoZA9QU9upump";
    if (addrs.includes(SORACAT)) {
      return HttpResponse.json(tokensMultiSoracat);
    }
    return HttpResponse.json(tokensMultiSolUsdc);
  },
);

/** GET /onchain/simple/networks/solana/token_price/:addresses */
export const cgTokenPrice = http.get(
  `${CG_BASE}/onchain/simple/networks/solana/token_price/:addresses`,
  () => HttpResponse.json(tokenPriceSol),
);

/** GET /onchain/networks/solana/tokens/:address/info */
export const cgTokenInfo = http.get(
  `${CG_BASE}/onchain/networks/solana/tokens/:address/info`,
  () => HttpResponse.json(tokenInfoSol),
);

/** Simulates a 429 then 200 on the second attempt. Use in tests with a custom counter. */
export function makeCg429ThenSuccess(path: string, body: unknown) {
  let calls = 0;
  return http.get(`${CG_BASE}${path}`, () => {
    calls++;
    if (calls === 1) {
      return HttpResponse.json(error429, {
        status: 429,
        headers: { "Retry-After": "0" },
      });
    }
    return HttpResponse.json(body as Record<string, unknown>);
  });
}

/** Simulates three consecutive 429s to trigger CG_UNAVAILABLE. */
export function makeCg429Always(path: string) {
  return http.get(`${CG_BASE}${path}`, () =>
    HttpResponse.json(error429, {
      status: 429,
      headers: { "Retry-After": "0" },
    }),
  );
}

// ── Jupiter ───────────────────────────────────────────────────────────────────

/** GET /swap/v2/build — SOL→USDC success */
export const jupBuild = http.get(
  `${JUP_BASE}/build`,
  ({ request }) => {
    const url = new URL(request.url);
    const inputMint = url.searchParams.get("inputMint");
    // For thin/unknown mints return 400 no-route
    const knownMints = new Set([
      "So11111111111111111111111111111111111111112",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    ]);
    if (!inputMint || !knownMints.has(inputMint)) {
      return HttpResponse.json(jupiterNoRoute, { status: 400 });
    }
    return HttpResponse.json(jupiterBuildSolUsdc);
  },
);

// ── Default handler set (all endpoints available, happy path) ─────────────────

export const defaultHandlers = [
  cgSupportedCurrencies,
  cgSimplePriceNgn,
  cgWalletBalances,
  cgTokensMultiSolUsdc,
  cgTokenPrice,
  cgTokenInfo,
  jupBuild,
  ...pajHandlers,
];
