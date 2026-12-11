import "server-only";
import { z } from "zod";

/** Rempa runs on Solana mainnet only. Canonical USDC (Circle) mint. */
export const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOLANA_CLUSTER = "mainnet-beta" as const;

const serverSchema = z.object({
  COINGECKO_API_KEY: z.string().min(1),
  JUPITER_API_KEY: z.string().min(1),
  /** Mainnet RPC with getSignaturesForAddress + simulateTransaction, e.g. Helius: https://mainnet.helius-rpc.com/?api-key=… */
  SOLANA_RPC_URL: z.string().url(),
  /** Kept for config compatibility. Only mainnet is supported; anything else is refused at startup. */
  SOLANA_CLUSTER: z.enum(["mainnet-beta", "mainnet"]).default("mainnet-beta"),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  /** PAJ Cash v2 business API key + webhook signing secret (whsec_…). Required for any payment to be created. */
  PAJ_API_KEY: z.string().min(1).optional(),
  PAJ_WEBHOOK_SECRET: z.string().min(16).optional(),
  PAJ_BASE_URL: z.string().url().default("https://api.paj.cash/pub/v2"),
  /** redis in production (enforced); memory for tests; file for single-process local dev. */
  PAYMENTS_STORE: z.enum(["memory", "file", "redis"]).optional(),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM: z.string().default("Rempa <noreply@rempa.app>"),
});

function parseEnv() {
  const cluster = process.env.SOLANA_CLUSTER;
  if (cluster && cluster !== "mainnet-beta" && cluster !== "mainnet") {
    throw new Error(`SOLANA_CLUSTER=${cluster} is not supported: Rempa runs on mainnet-beta only`);
  }
  const server = serverSchema.safeParse(process.env);
  if (!server.success) {
    const missing = server.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Missing or invalid env vars: ${missing}`);
  }
  return { ...server.data, SOLANA_CLUSTER, USDC_MINT: USDC_MAINNET };
}

export const env = parseEnv();
export type Env = typeof env;
