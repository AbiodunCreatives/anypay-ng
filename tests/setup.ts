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
process.env.MERCHANT_WALLET = "11111111111111111111111111111112";
process.env.MERCHANT_NAME = "Test Merchant";
process.env.MERCHANT_ADMIN_TOKEN = "test-admin-token-secret";
process.env.PAYMENTS_STORE = "memory";
process.env.PAYMENTS_MODE = "fixture";

// Deterministic network/mint regardless of the developer's shell: mainnet defaults, canonical USDC.
process.env.SOLANA_CLUSTER = "mainnet";
process.env.NEXT_PUBLIC_SOLANA_CLUSTER = "mainnet";
delete process.env.USDC_MINT;
