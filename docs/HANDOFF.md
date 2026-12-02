# Agent Handoff — AnyPay NG

**Date:** 2026-12-02  
**Handoff reason:** Approaching token usage limit — continuation agent picks up here.  
**Repo:** `/Users/macbook/anypay-ng`  
**Git log:** `git log --oneline` shows 2 commits on `main`.

---

## What is built and working

### ✅ Gate 2 — PASSED (88 tests)
All pure logic modules are complete with 100% branch coverage:
- `src/lib/payments/stateMachine.ts` — all 18 legal transitions, all illegal transitions throw `IllegalTransitionError`. Critical rule: `submitted` is never TTL-expired.
- `src/lib/money/{fiat,units,format}.ts` — bigint amounts, Decimal.js fiat math, `fiatToUsdcAtomic` rounds UP (merchant never short-changed), `ceilDiv`, formatters.
- `src/lib/liquidity/rules.ts` — all rules L0–L6, B1–B2, C1–C3 with boundary tests. SORACAT thin-token fixture gives `stop + [THIN_LIQUIDITY, BONDING_CURVE, STALE_TRADES]`.

### ✅ Core infrastructure complete
- `src/config/env.ts` — zod-validated env schema, throws at boot if any required var is missing
- `src/config/{constants,liquidity,programs}.ts` — all thresholds and program addresses
- `src/lib/payments/store/{memory,file,redis}.ts` — three store adapters behind a common interface; mutex locking per payment
- `src/lib/payments/types.ts` — `Payment`, `Attempt`, `PublicPayment` types

### ✅ Phase 3–8 complete (build passes, typecheck clean)
- **CoinGecko client** (`src/lib/coingecko/`) — all 7 endpoints, zod schemas, in-process LRU cache, single-flight, token-bucket rate limiter (400/min), retry with backoff + Retry-After, `10005` plan-restricted error handled
- **Jupiter client** (`src/lib/jupiter/`) — `/build` endpoint, 1 RPS queue, retries, `verifyJupiterProgram()` guard, zod schemas
- **Solana lib** (`src/lib/solana/`) — `buildPaymentTx.ts`, `inspectTx.ts`, `simulateAndSubmit.ts`, `verify.ts` (all from reference code), `rpc.ts`, `balances.ts`
- **Payment service** (`src/lib/payments/service.ts`) — `createPayment`, `toPublicPayment`, `getTokenList`, `createAttempt` (full sizing loop + liquidity gate + simulation), `submitAttempt` (hash check + re-inspect + sigVerify simulation + send), `getPaymentStatus` (poll + rebroadcast + verify + reconcile)
- **All API routes** — `POST /api/payments`, `GET /api/payments/[id]`, `GET /api/payments/[id]/tokens`, `POST /api/payments/[id]/attempts`, `POST /api/payments/[id]/attempts/[aid]/submit`, `GET /api/payments/[id]/status`
- **UI** — `WalletProvider`, `NetworkBanner`, `Attribution`, merchant/new page, pay/[paymentId] checkout (token list, review step, status panel, confirmed/failed/expired states), receipt page
- **Security** — CSP headers in `next.config.ts`, rate limiters, `verifyAdminToken` (timing-safe), input sanitization, `inspectTx` program allowlist
- **Scripts** — `scripts/dryrun-mainnet.ts` (simulate-only, no signing)
- **README.md** — full setup, How CoinGecko API is used, How Solana is used, liquidity thresholds + rationale

### ✅ Phase 10 (partial) — 121 tests passing
- **`src/lib/liquidity/copy.ts`** — all 15 stop/caution codes mapped to badge + UX copy line, `interpolate()`, `stopReason()` helpers. Wire this into `CheckoutClient.tsx`'s token list rendering.
- **`tests/fixtures/coingecko/*.json`** — 8 fixture files: `simple-price-ngn.json` (live-recorded), `simple-price-stale.json`, `wallet-balances-shopper.json` (synthetic with SORACAT/WOJAK/unpriced), `tokens-multi-sol-usdc.json` (live), `tokens-multi-soracat.json` (live — NOTE: SORACAT graduated Oct 2026, now price_usd=null, completed=true), `token-price-sol.json` (live), `token-info-sol.json` (live), `error-429.json`, `error-10005.json`
- **`tests/fixtures/jupiter/`** — `build-sol-usdc.json` (synthetic shape), `build-no-route-400.json`
- **`tests/fixtures/rpc/`** — `getTransaction-success.json`, `getTransaction-meta-err.json`
- **`tests/msw/handlers.ts`** — MSW v2 handlers for all CoinGecko + Jupiter endpoints, `makeCg429ThenSuccess()`, `makeCg429Always()`
- **`tests/setup.ts`** — vitest global setup (mocks `server-only`, sets dummy env vars)
- **`tests/unit/coingecko.client.test.ts`** — 23 tests: all 7 CG endpoints, 429→retry, 429×3→CG_UNAVAILABLE, 10005→CG_PLAN_RESTRICTED, RATE_STALE, key-not-in-errors, SORACAT canonical verdict, unpriced NO_PRICE
- **`tests/unit/inspectTx.test.ts`** — 10 tests: valid direct-USDC tx passes, 8 negative cases (wrong shopper, wrong amount, wrong memo, wrong ATA, wrong reference, Jupiter swap on direct plan, unknown program, no transfer, no memo)
- **`scripts/record-fixtures.ts`** — hits live CoinGecko + Jupiter once, strips wallet addresses, asserts key not in output
- **MSW downgraded to v2.7.5** (v3 requires Node 22; machine runs Node 20)
- **Zod schema fix**: `last_trade_timestamp` made optional in `TokenMultiAttributesSchema` (live API omits it for major tokens like SOL/USDC)

---

## What still needs to be done

### Phase 10 (remaining) — Tests

1. **Wire `copy.ts` into the checkout UI** — in `app/pay/[paymentId]/CheckoutClient.tsx`, import `stopReason` from `@/lib/liquidity/copy` and use it to render the badge and explanation line under each stopped/cautioned token in the token list. Currently the UI probably shows raw stop codes.

2. **`tests/unit/inspectTx.test.ts`** — Add the remaining negative cases from smoke-tests.md that aren't yet covered:
   - Injected `Approve` / `SetAuthority` instruction → `UNSAFE_TX`
   - `CloseAccount` to a non-shopper address → `UNSAFE_TX`
   - Two signers → `UNSAFE_TX`
   - Decimals wrong (9 instead of 6) → `UNSAFE_TX`

3. **Integration tests** (`tests/integration/`) — The spec is in `references/smoke-tests.md §A.2`. Key flows:
   - Idempotency-Key duplicate + 409 on body mismatch
   - Thin token attempt → 422 `THIN_LIQUIDITY`
   - SOL attempt (mock Jupiter + mock RPC simulate) → 200 with `transactionBase64`
   - Submit after `quoteExpiresAt` → 409 `QUOTE_EXPIRED`
   - Tampered tx → 400 `WALLET_MODIFIED_TX`
   - Double submit → same signature, `sendTransaction` called once
   - Status: `meta.err` → `failed`, public view never paid
   - Status: null + block height past → `failed` / `BLOCKHASH_EXPIRED`
   - Status: confirmed + verify mismatch → `failed` (not confirmed)
   - Status: confirmed + verify ok → `confirmed`

4. **Localnet tests** (`scripts/setup-localnet.ts`, `tests/integration/localnet.test.ts`) — requires Agave CLI (`solana-test-validator`). See smoke-tests.md §A.3.

5. **`scripts/record-fixtures.ts` with DRYRUN_SHOPPER** — Once Abiodun sets `DRYRUN_SHOPPER` in `.env.local`, re-run:
   ```bash
   COINGECKO_API_KEY=... JUPITER_API_KEY=... DRYRUN_SHOPPER=<pubkey> pnpm tsx scripts/record-fixtures.ts
   ```
   This will also record `wallet-balances-shopper.json` and the Jupiter `/build` fixture.

6. **Playwright E2E** (`tests/e2e/`) — See smoke-tests.md §A.4.

### Phase 11 — Audit
Run through `.kiro/skills/pay-any-token-checkout/references/audit-checklist.md`. Write findings to `docs/audit.md`. Key items:
- `never-look-paid` tests (a failed/expired payment never shows confirmed)
- `inspectTx` negative tests (covered above)
- Bundle secret check: `pnpm run secrets` + check `.next/static` for key patterns
- Git history secret scan: `git log -p | bash .kiro/skills/pay-any-token-checkout/scripts/check-secrets.sh --stdin`

### Phase 12 — preflight gate
Run `.kiro/skills/pay-any-token-checkout/scripts/preflight.sh` — it runs typecheck, lint, unit, integration, e2e, localnet, dryrun, secrets, bundle-secrets, audit in sequence. Everything must be green.

### Phase 13 — Demo, README, submission
Per `references/demo-and-submission.md`:
- 2–4 screenshots → `docs/screenshots/`
- `docs/demo-script.md` — 3-minute video script
- `docs/submission.md` — draft Earn form answers
- Deploy to Vercel with all env vars set
- Human: record video, take screenshots, submit on Superteam Earn

---

## Known issues and decisions

See `docs/decisions.md` for the full log. Key ones:

1. **`check-secrets.sh` bash 3.2 compat** — `mapfile` replaced with POSIX `while read` loop. macOS bash is 3.2.57.
2. **vitest 2.1.9** — downgraded from 5.x. Node 20 doesn't have `Map.groupBy`. Node 22 is recommended by SKILL.md but machine runs Node 20.
3. **`tsconfig.server.json`** — Next.js 16's plugin overrides `target` in `tsc --noEmit`. Separate tsconfig strips the plugin for the `typecheck` script.
4. **`cacheComponents: true`** removed — incompatible with `export const runtime = "nodejs"` in route handlers.
5. **`generateKeyPair()` for reference address** — using `@solana/kit`'s `generateKeyPair()` to get a fresh random keypair per attempt. Only the public key is stored (the reference). No private key is kept anywhere.

---

## Environment setup (for the next agent)

```bash
export PNPM_HOME="/Users/macbook/Library/pnpm"
export PATH="$PNPM_HOME:$PATH"
cd /Users/macbook/anypay-ng
```

`.env.local` does NOT exist yet — Abiodun must create it with real keys (see `docs/human-steps.md`).

For tests that don't need real keys, use `PAYMENTS_MODE=fixture` and `PAYMENTS_STORE=memory`.

---

## Running the project

```bash
# Tests (no keys needed)
pnpm test

# Typecheck
pnpm typecheck

# Build
COINGECKO_API_KEY=x JUPITER_API_KEY=x SOLANA_RPC_URL=https://api.mainnet-beta.solana.com \
MERCHANT_WALLET=<all-ones-public-key> MERCHANT_ADMIN_TOKEN=<token> \
pnpm build

# Dev (needs real .env.local)
pnpm dev
```

---

## Critical invariants — never break these

1. **"Paid" only after verifyPayment()** — `service.ts:getPaymentStatus` only sets `status = "confirmed"` after `verifyPayment()` returns `ok: true`. Every test must assert this.

2. **submitted is never TTL-expired** — `stateMachine.ts`: `TTL_PASSED` is not in the `submitted` row. Confirmed by test `"illegal: submitted + TTL_PASSED throws"`.

3. **inspectTx runs twice** — once on the unsigned tx (in `createAttempt`) and again on the signed tx (in `submitAttempt`). Never remove either call.

4. **No private key on the server** — `generateKeyPair()` is used for the reference address public key only. The keypair is immediately discarded.

5. **All amounts are bigint** — never convert token amounts to `Number`. The lint rule (eslint `no-restricted-syntax` for `parseFloat` and `Number(` in lib/) should be added to `.eslintrc` or `eslint.config.mjs`.

6. **API keys server-only** — `src/config/env.ts` does NOT export `COINGECKO_API_KEY`, `JUPITER_API_KEY`, or `SOLANA_RPC_URL` to the client. The `import "server-only"` guard in `env.ts` enforces this at build time.

---

## File map (what's where)

```
src/
  config/
    env.ts                    Zod env schema (server-only)
    constants.ts              All numeric constants (TTLs, mints, programs, fees)
    liquidity.ts              LIQ threshold object
    programs.ts               Jupiter program address + verifyJupiterProgram()
  lib/
    money/
      fiat.ts                 validateFiatAmount, fiatToUsdcAtomic, parseFiatPerUsdc
      units.ts                formatUnits, parseUnits, ceilDiv, toScaledBigint
      format.ts               formatFiat, formatUsdc, formatTokenAmount, sanitizeTokenString
    coingecko/
      schemas.ts              Zod schemas for all 7 endpoints
      cache.ts                LRU cache + single-flight
      ratelimit.ts            Token bucket (400/min)
      client.ts               All CoinGecko API calls
    jupiter/
      schemas.ts              JupBuildResponse zod schema
      client.ts               jupiterBuild() with 1 RPS queue
    solana/
      rpc.ts                  Singleton RPC client
      balances.ts             getSolBalance, getTokenAccounts, spendableSol
      buildPaymentTx.ts       From reference code (builds the v0 tx)
      inspectTx.ts            From reference code (safety checker)
      simulateAndSubmit.ts    From reference code (simulate + send)
      verify.ts               From reference code (on-chain verification)
    liquidity/
      rules.ts                evaluateTokenPreQuote, evaluateQuote, evaluateBalance (pure)
    payments/
      stateMachine.ts         transition(), IllegalTransitionError, helpers (pure)
      types.ts                Payment, Attempt, PublicPayment types
      service.ts              createPayment, createAttempt, submitAttempt, getPaymentStatus
      store/
        interface.ts          PaymentStore interface
        memory.ts             In-process store (tests)
        file.ts               JSON files in .data/ (local dev)
        redis.ts              Upstash Redis (production)
        index.ts              getStore() factory
    security/
      rateLimit.ts            Per-IP rate limiter
      headers.ts              verifyAdminToken (timing-safe), errorResponse, PAYMENT_ID_RE
  components/
    WalletProvider.tsx        ConnectionProvider + WalletProvider + ModalProvider
    NetworkBanner.tsx         Mainnet (amber) or Devnet (blue) banner
    Attribution.tsx           "Data by CoinGecko API" link
  app/
    layout.tsx                Root layout (Geist font)
    page.tsx                  Homepage → merchant/new
    merchant/new/page.tsx     Create payment link UI
    pay/[paymentId]/
      page.tsx                Server: load payment, pass to client
      CheckoutClient.tsx      Full checkout UI (token list, review, status, receipt)
      receipt/page.tsx        Server: confirmed payment receipt
    api/
      currencies/route.ts     GET /api/currencies
      payments/route.ts       POST /api/payments
      payments/[id]/route.ts  GET /api/payments/[id]
      payments/[id]/tokens/route.ts        GET ?wallet=
      payments/[id]/attempts/route.ts      POST
      payments/[id]/attempts/[aid]/submit/route.ts  POST
      payments/[id]/status/route.ts        GET
scripts/
  dryrun-mainnet.ts           Simulate-only end-to-end test (no wallet needed)
tests/
  unit/
    stateMachine.test.ts      37 tests — all transitions
    money.test.ts             20 tests — fiat math, units, format
    liquidity.test.ts         31 tests — all rules at boundaries
  fixtures/                   (empty — populate after getting keys)
  msw/                        (empty — write handlers.ts next)
  integration/                (empty — write after fixtures)
  e2e/                        (empty — write Playwright flows)
docs/
  decisions.md                Dated log of design changes
  human-steps.md              Things only Abiodun can do
  HANDOFF.md                  This file
```

---

## Next steps (in order)

1. Wait for Abiodun to fill `.env.local` (see `docs/human-steps.md`)
2. **Wire `copy.ts` into CheckoutClient** — `stopReason()` from `@/lib/liquidity/copy` → token list badge + line
3. **Complete inspectTx negative cases** — Approve, SetAuthority, CloseAccount non-shopper, extra signer, wrong decimals
4. **Write integration tests** (`tests/integration/`) — see smoke-tests.md §A.2 and "What still needs to be done" above
5. Re-run `scripts/record-fixtures.ts` with `DRYRUN_SHOPPER` set to get wallet-balances and Jupiter build fixtures
6. **Localnet** — `pnpm localnet` (requires `solana-test-validator`)
7. **Playwright E2E** — after wiring `NEXT_PUBLIC_E2E=1` wallet adapter
8. **Audit** — `docs/audit.md` per `references/audit-checklist.md`
9. **`pnpm preflight`** — all gates must be green
10. Vercel deploy, screenshots, demo script, submission draft

**Deadline: 15 Dec 2026 23:59 UTC. Feature freeze: 13 Dec.**
