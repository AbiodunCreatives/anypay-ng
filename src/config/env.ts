import "server-only";
import { z } from "zod";

const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDC_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

const serverSchema = z.object({
  COINGECKO_API_KEY: z.string().min(1),
  JUPITER_API_KEY: z.string().min(1),
  SOLANA_RPC_URL: z.string().url(),
  SOLANA_CLUSTER: z.enum(["mainnet", "devnet", "localnet"]).default("mainnet"),
  USDC_MINT: z.string().optional(),
  MERCHANT_WALLET: z.string().min(32),
  MERCHANT_NAME: z.string().default("Rempa Demo Shop"),
  MERCHANT_DEFAULT_CURRENCY: z.string().default("ngn"),
  MERCHANT_ADMIN_TOKEN: z.string().min(16),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  PAYMENTS_MODE: z.enum(["live", "fixture"]).default("live"),
  PAYOUTS_MODE: z.enum(["mock", "paj"]).default("mock"), // mock = simulated naira payouts, labelled Demo in the UI
  PAJ_API_KEY: z.string().min(1).optional(),
  PAJ_WEBHOOK_SECRET: z.string().min(16).optional(),
  PAJ_BASE_URL: z.string().url().default("https://api.paj.cash/pub/v2"),
  PAJ_USDC_MINT: z.string().optional(), // defaults to env.USDC_MINT at runtime
  PAYMENTS_STORE: z.enum(["memory", "file", "redis"]).default("file"),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  DRYRUN_SHOPPER: z.string().optional(),
  /** "1" = hosted UI demo: fixed naira rate, no CoinGecko/Jupiter/RPC calls. Never for real money. */
  DEMO_PRICING: z.enum(["0", "1"]).default("0"),
  /** "1" = hosted demo: code 123456 works for any email, state lives in signed cookies/URL tokens. */
  DEMO_AUTH: z.enum(["0", "1"]).default("0"),
  DEMO_HMAC_SECRET: z.string().min(16).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM: z.string().default("Rempa <noreply@rempa.app>"),
  OWNER_EMAIL: z.string().email().optional(),
});

const clientSchema = z.object({
  NEXT_PUBLIC_SOLANA_CLUSTER: z.enum(["mainnet", "devnet", "localnet"]).default("mainnet"),
  NEXT_PUBLIC_E2E: z.coerce.number().int().min(0).max(1).default(0),
});

function parseEnv() {
  const server = serverSchema.safeParse(process.env);
  if (!server.success) {
    const missing = server.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Missing or invalid env vars: ${missing}`);
  }
  const client = clientSchema.safeParse(process.env);
  if (!client.success) {
    const missing = client.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Missing or invalid client env vars: ${missing}`);
  }

  if (client.data.NEXT_PUBLIC_E2E === 1 && process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_E2E=1 is not allowed in production");
  }

  const cluster = server.data.SOLANA_CLUSTER;
  const usdcMint = server.data.USDC_MINT ?? (cluster === "devnet" ? USDC_DEVNET : USDC_MAINNET);

  return { ...server.data, ...client.data, USDC_MINT: usdcMint };
}

export const env = parseEnv();
export type Env = typeof env;
