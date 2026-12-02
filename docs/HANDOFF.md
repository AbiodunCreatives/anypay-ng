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

---

## What still needs to be done

### Phase 10 — Tests and smoke tests (PRIORITY — needed for Gate 10)

The codebase needs **MSW fixtures** and **integration tests**. The spec is in `.kiro/skills/pay-any-token-checkout/references/smoke-tests.md`. Key things needed:

1. **CoinGecko MSW fixtures** (`tests/fixtures/coingecko/`) — record from live API once keys are available:
   - `simple-price-ngn.json` — fiat rate response
   - `wallet-balances-shopper.json` — wallet balances (note: record how native SOL appears, see coingecko-api.md §3)
   - `tokens-multi-sol-usdc.json` — SOL and USDC token data
   - `tokens-multi-soracat.json` — SORACAT thin token (use the doc fixture values)
   - `token-price-sol.json` — fast price endpoint
   - `token-info-sol.json` — safety info
   - `rate-limited-429.json` — for retry tests
   - `plan-restricted-10005.json` — for fallback tests

2. **MSW handlers** (`tests/msw/handlers.ts`) — wire fixtures to CoinGecko and Jupiter endpoints

3. **CoinGecko unit tests** (`tests/unit/coingecko.client.test.ts`):
   - Happy path for each endpoint
   - 429 → retry → success
   - `10005` → falls back to RPC discovery
   - `null` price_usd handled
   - Stale `last_updated_at` → `RATE_STALE` error

4. **Liquidity copy** (`src/lib/liquidity/copy.ts`) — maps stop codes to UX copy strings (from `references/ux-copy.md`). Wire this into the checkout UI's `stopReason()` function.

5. **inspectTx unit tests** (`tests/unit/inspectTx.test.ts`):
   - Valid transaction passes
   - Injected `Approve` instruction fails with `UNSAFE_TX`
   - Wrong recipient amount fails
   - Wrong memo fails
   - Unknown program fails
   - Extra signer fails

6. **State machine service integration tests** (`tests/integration/`):
   - Full flow: create → attempt → submit → confirm (direct-USDC, localnet)
   - Tampered message → `WALLET_MODIFIED_TX`
   - Expired quote → `QUOTE_EXPIRED`
   - Double submit returns same signature
   - Not-landed after blockhash expiry → `failed` + retry allowed

7. **`scripts/record-fixtures.ts`** — script to hit live CoinGecko endpoints once and save sanitized responses to `tests/fixtures/`

8. **Gate 3 dryrun** — run `pnpm dryrun -- --cg-only` once keys are in `.env.local`

9. **Playwright E2E** (`tests/e2e/`) in fixture mode (`PAYMENTS_MODE=fixture`, `NEXT_PUBLIC_E2E=1`) — the scripted flows in `references/smoke-tests.md §A.4`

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
2. Write `src/lib/liquidity/copy.ts` — stop/caution code → UX copy string mapping
3. Write `scripts/record-fixtures.ts` — capture live CoinGecko responses
4. Write `tests/fixtures/coingecko/*.json` — fixtures from live or manually created
5. Write `tests/msw/handlers.ts` — MSW request handlers
6. Write `tests/unit/coingecko.client.test.ts` — Gate 3 tests
7. Write `tests/unit/inspectTx.test.ts` — Gate 5 negative tests
8. Write `tests/integration/` — full flow on localnet (Gate 6)
9. Run `pnpm dryrun` with real keys (Gate 5 live check)
10. Playwright E2E (Gate 8)
11. Audit (Phase 11)
12. Run `pnpm preflight` (Gate 10)
13. Vercel deploy, screenshots, demo script, submission draft

**Deadline: 15 Dec 2026 23:59 UTC. Feature freeze: 13 Dec.**
