import "server-only";
import { z } from "zod";

const serverSchema = z.object({
  PAJ_API_KEY: z.string().min(1),
  PAJ_WEBHOOK_SECRET: z.string().min(1).optional(),
  MERCHANT_NAME: z.string().default("Rempa Demo Shop"),
  MERCHANT_DEFAULT_CURRENCY: z.string().default("ngn"),
  MERCHANT_ADMIN_TOKEN: z.string().min(16),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  PAYMENTS_MODE: z.enum(["live", "fixture"]).default("live"),
  /** mock = simulated naira payouts (no real money, labelled Demo in the UI); paj = real PAJ Cash API */
  PAYOUTS_MODE: z.enum(["mock", "paj"]).default("mock"),
  PAYMENTS_STORE: z.enum(["memory", "file", "redis"]).default("file"),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  /** "1" = hosted UI demo: fixed naira rate, no PAJ API calls. Never for real money. */
  DEMO_PRICING: z.enum(["0", "1"]).default("0"),
  /** "1" = hosted demo: code 123456 works for any email, state lives in signed cookies/URL tokens. */
  DEMO_AUTH: z.enum(["0", "1"]).default("0"),
  DEMO_HMAC_SECRET: z.string().min(16).optional(),
  OWNER_EMAIL: z.string().email().optional(),
  RESEND_API_KEY: z.string().optional(),
});

const clientSchema = z.object({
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
  return { ...server.data, ...client.data };
}

export const env = parseEnv();
export type Env = typeof env;
