/**
 * scripts/record-fixtures.ts
 *
 * Hits live CoinGecko and Jupiter endpoints once, sanitises responses
 * (strips wallet addresses, never writes API keys), and saves pretty JSON
 * to tests/fixtures/.
 *
 * Usage:
 *   COINGECKO_API_KEY=cg-... JUPITER_API_KEY=jup-... DRYRUN_SHOPPER=<pubkey> \
 *     pnpm tsx scripts/record-fixtures.ts
 *
 * The script aborts if any fixture file would contain the API keys.
 * Re-run any time you want to refresh fixtures from the live API.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, "../tests/fixtures");

const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const JUP_BASE = "https://api.jup.ag/swap/v2";

const COINGECKO_API_KEY = process.env.COINGECKO_API_KEY;
const JUPITER_API_KEY = process.env.JUPITER_API_KEY;
const SHOPPER = process.env.DRYRUN_SHOPPER;

// Mints we care about
const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SORACAT_MINT = "2g4LS3y2myPe6vj9wTvoBE1wKqxvhnZPoZA9QU9upump";
const WOJAK_MINT = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";

function abort(msg: string): never {
  console.error(`[record-fixtures] ABORT: ${msg}`);
  process.exit(1);
}

function assertKeyNotInJson(json: string, label: string): void {
  if (COINGECKO_API_KEY && json.includes(COINGECKO_API_KEY)) {
    abort(`CoinGecko API key found in fixture: ${label}`);
  }
  if (JUPITER_API_KEY && json.includes(JUPITER_API_KEY)) {
    abort(`Jupiter API key found in fixture: ${label}`);
  }
}

async function fetchCg(path_: string, params: Record<string, string> = {}): Promise<unknown> {
  if (!COINGECKO_API_KEY) abort("COINGECKO_API_KEY not set");
  const url = new URL(`${CG_BASE}${path_}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString(), {
    headers: { "x-cg-pro-api-key": COINGECKO_API_KEY!, "Accept": "application/json" },
  });
  if (!res.ok) {
    const body = await res.text();
    abort(`CoinGecko ${path_} → ${res.status}: ${body}`);
  }
  return res.json();
}

async function fetchJup(path_: string, params: Record<string, string> = {}): Promise<unknown> {
  if (!JUPITER_API_KEY) abort("JUPITER_API_KEY not set");
  const url = new URL(`${JUP_BASE}${path_}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString(), {
    headers: { "x-api-key": JUPITER_API_KEY!, "Accept": "application/json" },
  });
  if (!res.ok) {
    const body = await res.text();
    console.warn(`[record-fixtures] Jupiter ${path_} → ${res.status}: ${body}`);
    return null;
  }
  return res.json();
}

/** Redact the shopper's wallet address from a JSON string */
function redactShopper(json: string): string {
  if (!SHOPPER) return json;
  return json.replaceAll(SHOPPER, "SHOPPER_WALLET_PLACEHOLDER");
}

async function save(dir: string, filename: string, data: unknown): Promise<void> {
  const json = redactShopper(JSON.stringify(data, null, 2)) + "\n";
  assertKeyNotInJson(json, filename);
  const full = path.join(FIXTURES_DIR, dir, filename);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, json, "utf8");
  console.log(`[record-fixtures] Saved ${path.relative(process.cwd(), full)}`);
}

async function main(): Promise<void> {
  console.log("[record-fixtures] Starting. This will make ~10 live API calls.");

  // 1. /simple/supported_vs_currencies (not saved — just verified)
  console.log("[record-fixtures] Checking supported currencies...");
  await fetchCg("/simple/supported_vs_currencies");
  console.log("[record-fixtures] ✓ Currencies OK");

  // 2. /simple/price — NGN
  console.log("[record-fixtures] Fetching fiat rate NGN...");
  const simplePrice = await fetchCg("/simple/price", {
    ids: "usd-coin",
    vs_currencies: "ngn",
    include_last_updated_at: "true",
    precision: "full",
  });
  await save("coingecko", "simple-price-ngn.json", simplePrice);

  // 3. /onchain/wallets/:address/balances (requires DRYRUN_SHOPPER)
  if (SHOPPER) {
    console.log("[record-fixtures] Fetching wallet balances...");
    const balances = await fetchCg(`/onchain/wallets/${SHOPPER}/balances`, {
      networks: "solana",
      sort: "value_usd_desc",
      per_page: "100",
    });
    await save("coingecko", "wallet-balances-shopper.json", balances);
  } else {
    console.warn("[record-fixtures] DRYRUN_SHOPPER not set — skipping wallet balances fixture");
  }

  // 4. /onchain/networks/solana/tokens/multi — SOL + USDC
  console.log("[record-fixtures] Fetching tokens/multi SOL+USDC...");
  const tokensMultiSolUsdc = await fetchCg(
    `/onchain/networks/solana/tokens/multi/${SOL_MINT},${USDC_MINT}`,
    { include: "top_pools" },
  );
  await save("coingecko", "tokens-multi-sol-usdc.json", tokensMultiSolUsdc);

  // 5. /onchain/networks/solana/tokens/multi — SORACAT
  console.log("[record-fixtures] Fetching tokens/multi SORACAT...");
  const tokensMultiSoracat = await fetchCg(
    `/onchain/networks/solana/tokens/multi/${SORACAT_MINT}`,
    { include: "top_pools" },
  );
  await save("coingecko", "tokens-multi-soracat.json", tokensMultiSoracat);

  // 6. /onchain/simple/networks/solana/token_price — SOL
  console.log("[record-fixtures] Fetching token price SOL...");
  const tokenPriceSol = await fetchCg(
    `/onchain/simple/networks/solana/token_price/${SOL_MINT}`,
    { include_total_reserve_in_usd: "true", include_24hr_vol: "true" },
  );
  await save("coingecko", "token-price-sol.json", tokenPriceSol);

  // 7. /onchain/networks/solana/tokens/:address/info — SOL
  console.log("[record-fixtures] Fetching token info SOL...");
  const tokenInfoSol = await fetchCg(`/onchain/networks/solana/tokens/${SOL_MINT}/info`);
  await save("coingecko", "token-info-sol.json", tokenInfoSol);

  // 8. Jupiter /build — SOL→USDC (1 SOL input as a probe)
  if (SHOPPER) {
    console.log("[record-fixtures] Fetching Jupiter /build SOL→USDC...");
    const jupBuild = await fetchJup("/build", {
      inputMint: SOL_MINT,
      outputMint: USDC_MINT,
      amount: "1000000000", // 1 SOL
      taker: SHOPPER,
      slippageBps: "50",
    });
    if (jupBuild) {
      await save("jupiter", "build-sol-usdc.json", jupBuild);
    }
  } else {
    console.warn("[record-fixtures] DRYRUN_SHOPPER not set — skipping Jupiter build fixture");
  }

  console.log("[record-fixtures] Done. All fixtures saved to tests/fixtures/");
}

main().catch((err) => {
  console.error("[record-fixtures] Fatal:", err);
  process.exit(1);
});
