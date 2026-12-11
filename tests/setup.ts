/**
 * Vitest global setup.
 * - Mocks "server-only" so CoinGecko/Solana/Jupiter modules import in tests.
 * - Sets dummy env vars consumed by src/config/env.ts.
 */
import { vi } from "vitest";

// "server-only" is a package that throws when imported in non-server contexts.
// In vitest (Node), we simply neutralise it.
vi.mock("server-only", () => ({}));

// Minimal env vars required by src/config/env.ts at import time.
// Use obviously fake values — no real API calls should be made in unit tests;
// all network traffic is intercepted by MSW.
process.env.COINGECKO_API_KEY = "cg-test-key-1234567890";
process.env.JUPITER_API_KEY = "jup-test-key-1234567890";
process.env.SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
process.env.PAYMENTS_STORE = "memory";
process.env.APP_ORIGIN = "https://rempa.test";
// PAJ is faked with MSW (tests/msw/paj.ts); these only have to look like real values.
process.env.PAJ_API_KEY = "paj-test-key-1234567890";
process.env.PAJ_WEBHOOK_SECRET = "whsec_" + "ab".repeat(32);
process.env.PAJ_BASE_URL = "https://api.paj.cash/pub/v2";

// Deterministic network regardless of the developer's shell: mainnet only.
process.env.SOLANA_CLUSTER = "mainnet-beta";
