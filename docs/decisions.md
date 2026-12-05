# Design decisions and doc contradictions

## 2026-12-02

### check-secrets.sh: `mapfile` replaced for macOS bash 3.2 compatibility
The pack's `check-secrets.sh` used `mapfile -t` (bash 4+). macOS ships bash 3.2.57. Replaced with a `while IFS= read -r` loop that is POSIX-compatible and produces identical behaviour. No security impact.

### vitest downgraded from 5.x to 2.1.9
vitest 5.x uses `Map.groupBy` (ES2024), which is not available in Node 20. Node 22 is recommended by the SKILL.md but the machine runs Node 20.19.0. Downgraded vitest to 2.1.9 (compatible with Node 18+). All tests pass.

### tsconfig.server.json added for typecheck
Next.js 16's TS plugin overrides `target` to ES5/ES2017 internally when running `tsc --noEmit`. Added `tsconfig.server.json` that extends the main tsconfig but strips the Next.js plugin, enabling correct ES2020 target for `pnpm typecheck`.

## 2026-12-05

### RATE_STALE tests aligned with fetch-time freshness
Commit c567721 changed `getFiatRate` to judge freshness by our own `fetchedAt` instead of CoinGecko's
`last_updated_at` (USDC rarely moves, so `last_updated_at` can be hours old while the price is correct).
Two unit tests still expected the old behaviour and failed on `main`. They now assert the new contract:
an old `last_updated_at` is accepted, and a cached rate fetched more than `RATE_STALE_SECONDS` (600 s)
ago throws `RATE_STALE`.

### UI redesign (light consumer-fintech theme)
Replaced inline styles with one shared CSS module (`src/components/ui.module.css`) and an `AppShell`
component. No UI framework added. Token logos render only from CSP-allowlisted hosts
(`coin-images.coingecko.com`, `assets.geckoterminal.com`), with an initials fallback. Liquidity stop and
caution codes now go through `verdictDisplay()` in `src/lib/liquidity/copy.ts`, and API error codes go through
`src/lib/payments/errorCopy.ts`, so the shopper never sees a raw code.

### Review step shows the token amount in display units
`createAttempt` returns `display.payAmount` in atomic units. The old review step printed that raw number.
The checkout now formats it with the selected token's decimals via `formatUnits` (bigint-safe).
