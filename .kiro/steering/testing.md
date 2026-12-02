---
inclusion: fileMatch
fileMatchPattern: ["tests/**/*", "**/*.test.ts", "**/*.test.tsx", "**/*.spec.ts", "playwright.config.*", "vitest.config.*"]
---
# Testing standards

- Unit tests (vitest) for all pure modules: money, units, liquidity rules, state machine, inspectTx.
- External HTTP is mocked with msw using fixtures in `tests/fixtures/`. Unit and integration tests
  never call live CoinGecko or Jupiter. Fixture shapes must match the documented response schemas.
- Localnet integration (`solana-test-validator`) covers the direct-USDC path and verification logic
  with a locally minted 6-decimal "USDC". Swaps cannot run on localnet or devnet (Jupiter is mainnet-only).
- The mainnet path is covered by `scripts/dryrun-mainnet.ts`. It builds a real quote and **simulates
  only** (never sends). It's read-only and needs no private key.
- E2E (Playwright) runs against `pnpm dev` with `PAYMENTS_MODE=fixture` and a test wallet that exists
  only when `NEXT_PUBLIC_E2E=1`. The build must fail if `NEXT_PUBLIC_E2E=1` with `NODE_ENV=production`.
- Every bug fix adds a regression test first.
- The full smoke-test matrix is in `.kiro/skills/pay-any-token-checkout/references/smoke-tests.md`.
