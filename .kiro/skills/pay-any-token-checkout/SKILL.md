---
name: pay-any-token-checkout
description: Build, audit, debug and smoke-test end to end the Solana pay-with-any-token checkout for the Long Tail CoinGecko x Superteam Consumer Apps track. Merchant prices in NGN or another fiat, CoinGecko converts to USDC and checks onchain price and pool liquidity, shopper signs one Jupiter swap-and-pay transaction, merchant USDC receipt is verified on chain. Use for bootstrap, CoinGecko or Jupiter integration, transaction building, liquidity rules, payment state machine, security audit, debugging failed payments, fixtures, smoke tests, demo script, README or submission prep.
license: MIT
compatibility: Node.js 20+ (22 LTS recommended), pnpm 9+, network access to pro-api.coingecko.com, api.jup.ag and a Solana mainnet RPC. Optional Agave/Solana CLI for solana-test-validator.
metadata:
  author: bioduncrypt_
  version: "1.0.0"
  verified-against-docs: "2026-12-01"
---

# Pay-with-any-token checkout: build, audit, debug, smoke-test

Follow this playbook top to bottom. Each **phase** ends with a **GATE**. Don't start the next phase
until the gate passes. Track tasks in `.kiro/specs/pay-any-token-checkout/tasks.md`.

Reference files (load only when a step tells you to):
- `references/coingecko-api.md`: exact endpoints, params, response fields, caching, rate limits, errors
- `references/jupiter-solana.md`: Jupiter Swap V2 `/build` + `/order`, instruction assembly, kit code, verification
- `references/ux-copy.md`: every user-facing string (stop reasons, statuses, errors)
- `references/debug-runbook.md`: symptom, diagnosis, fix
- `references/smoke-tests.md`: automated + manual test matrix with expected assertions
- `references/audit-checklist.md`: security, compliance, newbie, DQ risk audit
- `references/demo-and-submission.md`: 3-minute demo script, README template, Earn form answers
- `scripts/check-secrets.sh`, `scripts/verify-docs.sh`, `scripts/preflight.sh`

> **Golden rule:** a payment is "paid" only when `verifyPayment()` (Phase 7) returns `ok: true` from a
> confirmed on-chain transaction. Nothing else (wallet callback, RPC send result, Jupiter response,
> client state) may set the paid state.

---

## Phase 0: Preconditions (human steps, write them to `docs/human-steps.md`)

1. Abiodun has a Superteam Earn profile and claimed the **CoinGecko Analyst key** via the Tally form
   (deadline **12 Dec 2026 23:59 UTC**). Key goes in `.env.local` as `COINGECKO_API_KEY`.
2. A **Jupiter API key** from https://developers.jup.ag/portal (Free tier is 1 RPS; keyless is 0.5 RPS and
   shared-IP 429s are common). Goes in `JUPITER_API_KEY`.
3. A keyed **mainnet RPC URL** (Helius, Triton, QuickNode or similar free tier) in `SOLANA_RPC_URL`.
4. A **merchant wallet** (a fresh Phantom account is fine) whose public address goes in `MERCHANT_WALLET`.
   It must already have a USDC token account: send it 0.01 USDC once. Never put its private key anywhere.
5. A **shopper test wallet** with about $15 of SOL, about $2 of USDC and one tiny memecoin balance (for the
   thin-token demo), plus about 0.02 SOL for fees.

Run `scripts/verify-docs.sh` once at the start. It re-fetches the docs this pack was verified against and
fails if key fields disappeared. If it fails, read the changed doc, update the reference file, and log it in
`docs/decisions.md`.

---

## Phase 1: Bootstrap

```bash
pnpm create next-app@latest anypay-ng --ts --eslint --app --src-dir --import-alias "@/*" --use-pnpm --no-tailwind
cd anypay-ng
# Re-check versions first: npm view <pkg> version. Pin exact versions (pnpm add -E).
pnpm add -E @solana/kit@8 @solana-program/token @solana-program/memo @solana-program/system @solana-program/compute-budget
pnpm add -E @solana/wallet-adapter-react @solana/wallet-adapter-react-ui @solana/wallet-adapter-base @solana/web3.js@1.99.0
pnpm add -E zod decimal.js nanoid server-only qrcode @upstash/redis
pnpm add -E -D vitest @vitest/coverage-v8 msw @playwright/test tsx prettier @types/qrcode
pnpm exec playwright install chromium
```

Notes:
- `@solana/web3.js` latest on npm is **3.x**. The wallet adapter peer-depends on `^1.99.0`, so pin `1.99.0`
  and use it **only in client components** for `VersionedTransaction` (de)serialization.
- Do not install `@solana/pay`. We implement the reference-key pattern directly with kit.
- Tailwind is optional. Plain CSS modules keep the bundle small. The design goal is clean, big type, and one
  primary button per screen.

Create:
- `.gitignore`: `.env*` except `!.env.example`, `.next`, `coverage`, `test-ledger`, `tests/.recordings-raw`.
- `.env.example`: copy from this pack's `.env.example`.
- `src/config/env.ts`: zod schema. Server vars: `COINGECKO_API_KEY`, `JUPITER_API_KEY`, `SOLANA_RPC_URL`,
  `SOLANA_CLUSTER` (`mainnet` | `devnet` | `localnet`), `MERCHANT_WALLET`, `MERCHANT_NAME`,
  `MERCHANT_DEFAULT_CURRENCY` (default `ngn`), `MERCHANT_ADMIN_TOKEN`, `USDC_MINT` (defaults by cluster),
  `PAYMENTS_STORE` (`memory`|`file`|`redis`), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`,
  `PAYMENTS_MODE` (`live`|`fixture`), `APP_ORIGIN`. Client vars: `NEXT_PUBLIC_SOLANA_CLUSTER`, `NEXT_PUBLIC_E2E`.
  Throw at boot if a required var is missing or if `NEXT_PUBLIC_E2E=1` and `NODE_ENV=production`.
- `package.json` scripts:
  `dev`, `build`, `start`, `typecheck` (`tsc --noEmit`), `lint`, `test` (`vitest run`),
  `test:int` (`vitest run tests/integration`), `test:e2e` (`playwright test`), `dryrun` (`tsx scripts/dryrun-mainnet.ts`),
  `localnet` (`tsx scripts/setup-localnet.ts`), `secrets` (`bash .kiro/skills/pay-any-token-checkout/scripts/check-secrets.sh`),
  `preflight` (`bash .kiro/skills/pay-any-token-checkout/scripts/preflight.sh`).
- Install a git pre-commit hook (`.githooks/pre-commit` + `git config core.hooksPath .githooks`) that runs `pnpm secrets`.

**GATE 1:** `pnpm typecheck && pnpm lint && pnpm build && pnpm secrets` all pass. `git log` shows the first
commit dated on or after 1 Dec 2026.

---

## Phase 2: Architecture, data flow, state machine, money rules

### 2.1 Components
```
Browser (Next.js page)                       Server (route handlers, Node runtime)            External
───────────────────────                      ─────────────────────────────────────            ────────
WalletProvider (wallet-adapter)              PaymentService (state machine, store)
TokenList / PayButton / StatusPanel   ──►    CoinGeckoClient (key, cache, rate limit)  ──►    pro-api.coingecko.com
   signTransaction() only                    JupiterClient (/build)                    ──►    api.jup.ag/swap/v2
                                             TxBuilder + inspectTx + simulate          ──►    Solana RPC (keyed)
                                             Sender + Verifier                         ──►    Solana RPC
```
The browser never talks to CoinGecko, Jupiter or the RPC. It talks only to our `/api/*`, and to the wallet.

### 2.2 End-to-end data flow (happy path, ₦15,000 paid with SOL)
1. Merchant `POST /api/payments` `{ fiatCurrency:"ngn", fiatAmount:"15000" }` with header
   `Authorization: Bearer <MERCHANT_ADMIN_TOKEN>` and `Idempotency-Key: <uuid>`.
   Server fetches `GET /simple/price?ids=usd-coin&vs_currencies=ngn&include_last_updated_at=true&precision=full`,
   computes `usdcTargetAtomic = ceil(15000 / ngnPerUsdc × 10^6)`, stores the Payment with the rate snapshot,
   `priceLockedUntil = now + 10 min`, `expiresAt = now + 30 min`, and returns `{ id, url: APP_ORIGIN/pay/<id> }`.
2. Shopper opens `/pay/<id>`. `GET /api/payments/<id>` returns the public view (fiat amount, USDC amount,
   merchant name, status, expiry, rate + "Data by CoinGecko API").
3. Shopper connects the wallet. `GET /api/payments/<id>/tokens?wallet=<pubkey>`:
   CoinGecko wallet balances, then CoinGecko tokens/multi (liquidity + launchpad), then an RPC cross-check of
   balances, then `evaluateToken()` gives a list sorted Go-first with a verdict + one-line reason each.
4. Shopper taps "Pay with SOL". `POST /api/payments/<id>/attempts` `{ wallet, inputMint }`:
   re-check token info, size the input amount with Jupiter `/build`, liquidity gate (price impact, CG
   deviation), build one v0 transaction, `inspectTx()`, pre-sign simulation that proves the merchant ATA gains
   exactly `usdcTargetAtomic`. Response `{ attemptId, transactionBase64, quoteExpiresAt, display:{payAmount, payToken, merchantGets, rate} }`.
5. Browser: `VersionedTransaction.deserialize`, then `wallet.signTransaction(tx)`, then
   `POST /api/payments/<id>/attempts/<aid>/submit` `{ signedTransactionBase64 }`.
6. Server: decode, check the message bytes equal what we built (sha256), check the fee-payer signature, run
   `inspectTx()` again, simulate again with `sigVerify:true`, `sendTransaction`, store the signature, status
   `submitted`. Return `{ status:"submitted", signature }`.
7. Browser polls `GET /api/payments/<id>/status` every 1.5 s. Server: `getSignatureStatuses`; rebroadcast
   the same signed bytes every 2 s while `blockHeight ≤ lastValidBlockHeight`; when `confirmed`, run
   `verifyPayment()`; on `ok`, status `confirmed`, then the receipt page.

### 2.3 State machine (pure module `src/lib/payments/stateMachine.ts`)

Payment `status` values (exactly these): `created`, `quoting`, `liquidity_check`, `awaiting_signature`,
`submitted`, `confirmed`, `failed`, `expired`.

| From | Event | To | Guard / side effect |
|---|---|---|---|
| created | START_ATTEMPT | quoting | not expired; no attempt in `submitted` |
| quoting | QUOTE_OK | liquidity_check | quote parsed, sized |
| quoting | QUOTE_FAIL | created | store reason (NO_ROUTE, 429, etc.), the shopper can pick another token |
| liquidity_check | LIQ_PASS | awaiting_signature | tx built, inspected, simulated OK |
| liquidity_check | LIQ_STOP | created | store stop reasons; attempt status `rejected` |
| awaiting_signature | SIGNED_SUBMIT | submitted | message hash matches, simulation OK, send accepted |
| awaiting_signature | QUOTE_EXPIRED / USER_REJECTED / WALLET_DISCONNECTED | created | attempt `expired`/`cancelled` |
| submitted | CONFIRMED_VERIFIED | confirmed | `verifyPayment().ok === true` **only** |
| submitted | TX_ERROR | failed | `meta.err` non-null or a verification mismatch |
| submitted | BLOCKHASH_EXPIRED_NOT_LANDED | failed | `getSignatureStatuses` null **and** current block height > `lastValidBlockHeight` |
| failed | START_ATTEMPT | quoting | retry allowed if not expired |
| any non-terminal (except submitted) | TTL_PASSED | expired | `now > expiresAt` |
| submitted | TTL_PASSED | submitted | **never expire a submitted payment.** Resolve the signature first |

Terminal: `confirmed`, `expired`. `failed` is retryable. Encode this as a transition table plus
`transition(state, event): state | Error`, and unit-test every row and every illegal transition.

### 2.4 Data model
```ts
type Payment = {
  id: string;                 // nanoid(22), ~131 bits
  merchantWallet: string;     // from env at creation
  fiatCurrency: string;       // lowercase, e.g. "ngn"
  fiatAmount: string;         // decimal string, max 2 dp
  usdcMint: string;
  usdcTargetAtomic: string;   // bigint as string
  rate: { fiatPerUsdc: string; source: "coingecko:/simple/price usd-coin"; lastUpdatedAt: number; fetchedAt: number };
  status: PaymentStatus;
  createdAt: number; priceLockedUntil: number; expiresAt: number;
  idempotencyKey: string;
  attempts: string[];         // attempt ids, newest last
  paidAttemptId?: string; paidSignature?: string; paidSlot?: string;
};
type Attempt = {
  id: string; paymentId: string; wallet: string; inputMint: string; inputDecimals: number;
  path: "swap" | "direct-usdc";
  inAmountAtomic: string; quoteOutAtomic: string; minOutAtomic: string; priceImpactPct: string; slippageBps: number;
  cgPriceUsd: string; cgReserveUsd: string; verdict: Verdict;
  referenceAddress: string;   // fresh random pubkey per attempt (no private key needed)
  memo: string;               // "anypay:<paymentId>:<attemptId>"
  messageSha256: string; unsignedTxBase64: string;
  lastValidBlockHeight: string; quoteExpiresAt: number;
  status: "quoting"|"liquidity_check"|"rejected"|"awaiting_signature"|"submitted"|"confirmed"|"failed"|"expired"|"cancelled";
  signature?: string; signedTxBase64?: string; error?: { code: string; detail?: string };
  createdAt: number; updatedAt: number;
};
```

### 2.5 Idempotency and concurrency
- `POST /api/payments` requires `Idempotency-Key`. Same key + same body returns the same payment. Same key +
  different body gives 409.
- Per payment, take a lock (`SET lock:<id> NX PX 15000` in Redis, a mutex in memory/file) around every state
  transition.
- **Only one attempt may be in `submitted`** per payment. A new attempt is refused (409 `ATTEMPT_IN_FLIGHT`)
  until the in-flight signature resolves as confirmed, failed, or not-landed-and-expired. This stops double payment.
- `submit` is idempotent: the same signed bytes give the same signature, so resubmitting returns the stored result.
- The reference address is unique per attempt. Reconciliation uses
  `getSignaturesForAddress(reference)` to find a transaction even if the browser crashed after the wallet signed.
- When the payment is `confirmed`, every later call returns the stored receipt. Never build a new transaction.

### 2.6 Expiry
- Payment link TTL: `PAYMENT_TTL_SECONDS = 1800`.
- Fiat rate lock: `PRICE_LOCK_SECONDS = 600`. After that, the next attempt refreshes the rate and recomputes
  `usdcTargetAtomic` **before** quoting. The UI shows the change ("Price updated: now 11.02 USDC").
- Quote TTL: `QUOTE_TTL_SECONDS = 30`, and never beyond the transaction's `lastValidBlockHeight`. The submit
  endpoint refuses a signed transaction after `quoteExpiresAt` with `QUOTE_EXPIRED`, and the UI offers
  "Get a new quote". (The transaction would also fail on chain once the blockhash expires, so this is belt and braces.)

### 2.7 Money and decimals
- Fiat: `Decimal` from `decimal.js`, configured `Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP })`.
  Validate `fiatAmount` against `^\d{1,9}(\.\d{1,2})?$`, then `> 0` and `≤ MAX_PAYMENT_FIAT[currency]` (set a USD
  equivalent cap of `MAX_PAYMENT_USD = 200` for the demo).
- Fiat to USDC: `usdc = fiatAmount / fiatPerUsdc`, rounded **up** to 6 dp (`toDecimalPlaces(6, Decimal.ROUND_UP)`),
  then `usdcTargetAtomic = BigInt(usdc.mul(1e6).toFixed(0))`. Rounding up means the merchant is never short-changed.
- Token amounts are always `bigint` in base units. Decimals come from the **on-chain mint account** (truth).
  CoinGecko `decimals` is a cross-check only, so log a mismatch and trust the chain.
- Display: `formatUnits(amount: bigint, decimals: number, maxFrac = 6)` with no float conversion, and
  `formatFiat(Decimal, currency)` via `Intl.NumberFormat("en-NG", { style:"currency", currency:"NGN" })` (locale per currency).
- Never `Number(x)` on an amount. Lint rule: ban `parseFloat` and `Number(` in `src/lib/money`, `src/lib/solana`,
  `src/lib/payments` (eslint `no-restricted-syntax`).

### 2.8 Slippage
- Swap path: `slippageBps = 50` when the token's `total_reserve_in_usd ≥ 1,000,000`, else `100`. Hard cap `MAX_SLIPPAGE_BPS = 100`.
- The input amount is sized so Jupiter's **`otherAmountThreshold` (minimum out after slippage) ≥ usdcTargetAtomic**.
  The swap reverts on chain if out < threshold, and the transfer to the merchant is exactly `usdcTargetAtomic`, so
  the merchant gets exactly the target or the whole transaction reverts. Any surplus USDC (usually < 1%) stays in
  the shopper's own USDC account. Tell them so in the UI.

**GATE 2:** `src/lib/payments/stateMachine.ts`, `src/lib/money/*` and their unit tests exist; `pnpm test` passes
with 100% branch coverage on these files (`vitest --coverage`).

---

## Phase 3: CoinGecko integration (load `references/coingecko-api.md` now)

Base URL `https://pro-api.coingecko.com/api/v3`. Header `x-cg-pro-api-key: ${COINGECKO_API_KEY}`. Server only.
Using a Pro key against `api.coingecko.com` returns error 10010, and a missing key returns 10002.

| Purpose | Endpoint | Key params | Fields we read | Cache TTL |
|---|---|---|---|---|
| Fiat list | `GET /simple/supported_vs_currencies` | — | string array, filtered to allowlist `ngn,eur,gbp,cad,aud,myr,php,usd` | 24 h |
| Fiat to USDC rate | `GET /simple/price` | `ids=usd-coin&vs_currencies=<fiat>&include_last_updated_at=true&precision=full` | `["usd-coin"][<fiat>]`, `["usd-coin"].last_updated_at` | 60 s |
| Wallet token discovery | `GET /onchain/wallets/{address}/balances` | `networks=solana&per_page=100&sort=value_usd_desc` | `data.attributes.balances[]`: `address, token_type, symbol, name, decimals, balance_raw, price_usd, value_usd, total_reserve_in_usd, coingecko_coin_id` | 15 s |
| Liquidity + launch status (batch ≤ 50) | `GET /onchain/networks/solana/tokens/multi/{addresses}` | `include=top_pools` | `data[].attributes`: `address, decimals, price_usd, total_reserve_in_usd, volume_usd.h24, last_trade_timestamp, launchpad_details.completed`; `included[]` pool `reserve_in_usd`, `name` | 30 s |
| Fast price + reserve (batch ≤ 100) | `GET /onchain/simple/networks/solana/token_price/{addresses}` | `include_total_reserve_in_usd=true&include_24hr_vol=true` | `data.attributes.token_prices[addr]`, `total_reserve_in_usd[addr]`, `h24_volume_usd[addr]`, `last_trade_timestamp[addr]` | 15 s |
| Token safety (selected token) | `GET /onchain/networks/solana/tokens/{address}/info` | — | `is_honeypot` (bool or "unknown"), `gt_score`, `gt_verified`, `mint_authority`, `freeze_authority`, `launchpad_details` | 10 min |
| Usage (ops) | `GET /key` | — | `rate_limit_request_per_minute`, `current_remaining_monthly_calls` | none |

Rules:
1. Wallet balances is **Analyst-plan-or-above only** (error 10005 below it). If it fails, fall back to RPC
   discovery (`getBalance` + `getTokenAccountsByOwner` for both token programs) and price the mints with the
   `token_price` endpoint. The UI must work either way.
2. The CoinGecko representation of **native SOL** in wallet balances (`token_type: "native"`) is not documented
   for Solana. Record a live fixture on day 1 (`scripts/record-fixtures.ts`), and map native to the wSOL mint
   `So111…112` for pricing and Jupiter. Write what you observed into `references/coingecko-api.md`.
3. All numeric fields are **strings** (some with 70+ digits). Parse with `new Decimal(str)`. Nullable fields
   (`price_usd`, `value_usd`, `market_cap_usd`, `balance`) may be `null`. Fall back to `balance_raw` + `decimals`.
4. Freshness: reject the fiat rate if `now - last_updated_at > 600 s` (error `RATE_STALE`). Reject a token whose
   `last_trade_timestamp` is older than `MAX_LAST_TRADE_AGE_SECONDS` (rule L3).
5. Rate limiting: a token bucket at **400 req/min** (80% of 500). Single-flight: coalesce identical in-flight
   requests. On 429 or 5xx, retry up to 3 times with backoff 500 ms, 1 s, 2 s + jitter, and honour `Retry-After` if
   present. For non-critical displays (list badges) you may serve stale data up to 120 s, labelled "updated 1 min
   ago". **Never use stale data to build a transaction.** Quote-time calls must be fresh (≤ 30 s) or fail closed.
6. Validate every response with zod (`src/lib/coingecko/schemas.ts`). An unknown shape is an error, not undefined behaviour.
7. Log `{endpoint, status, ms, cacheHit}` only. Never log the key or full URLs with query keys.
8. Budget: 500k credits/month is plenty (1 request = 1 credit). Still, never poll CoinGecko from the browser. All
   traffic goes through the server cache.

**GATE 3:** `tests/unit/coingecko.*.test.ts` pass against msw fixtures for every endpoint above, including 401,
429 (retry then success), 10005 (fallback to RPC discovery), a null `price_usd`, and a stale `last_updated_at`.
`pnpm dryrun -- --cg-only` hits the live API once per endpoint and prints parsed values (no key printed).

---

## Phase 4: Balance discovery and the liquidity rule

### 4.1 Discovery (`src/lib/solana/balances.ts` + `GET /api/payments/[id]/tokens?wallet=`)
1. Validate `wallet` with kit `isAddress()`. Reject otherwise (400).
2. CoinGecko wallet balances (Phase 3) give candidate tokens (`value_usd_min=0.5` to drop dust).
3. RPC truth: `getBalance(wallet)` for SOL. `getTokenAccountsByOwner(wallet, { programId: TOKEN }, { encoding:"jsonParsed" })`
   **and** the same for `TOKEN_2022`. Sum per mint (a wallet can hold several accounts for one mint).
4. Merge: amounts from RPC; price, reserve, names and logos from CoinGecko. A mint on chain but missing at
   CoinGecko gets verdict `stop` / `NO_PRICE`.
5. Batch the mints into `tokens/multi` (≤ 50 per call) for `launchpad_details`, `last_trade_timestamp` and the top pool.
6. For each token call `evaluateToken()` (pure, below) with the payment's USD value, and return
   `[{ mint, symbol, name, logoUrl?, decimals, balanceAtomic, valueUsd, verdict, reasons[], maxPayableFiat }]`,
   sorted: Go first by value, then Caution, then Stop.
7. Native SOL spendable = `lamports − FEE_RESERVE_LAMPORTS (10_000_000 = 0.01 SOL)`. USDC is always shown first
   when held ("Pay directly with USDC, no swap").

### 4.2 The liquidity rule (`src/config/liquidity.ts` + `src/lib/liquidity/rules.ts`)

```ts
export const LIQ = {
  MIN_TOTAL_RESERVE_USD: 50_000,     // L1: absolute floor of pool money for the token across its pools (CoinGecko total_reserve_in_usd)
  MIN_RESERVE_MULTIPLE: 200,         // L2: reserve must be ≥ 200 × payment USD value
  MAX_LAST_TRADE_AGE_SECONDS: 3_600, // L3: a trade in the last hour, otherwise the price is stale
  MAX_PRICE_IMPACT_PCT: 1.0,         // L5: Jupiter priceImpactPct (decimal ratio on /build, so 0.01 = 1%)
  MAX_CG_DEVIATION_PCT: 3.0,         // L6: effective swap cost vs CoinGecko price
  MIN_GT_SCORE_CAUTION: 30,          // C1: below this, show a caution (not a stop)
} as const;
```

Hard stops (any one is a **stop**):
- **L0 NO_PRICE**: CoinGecko has no `price_usd`/`token_prices` for the mint.
- **L1 THIN_LIQUIDITY**: `total_reserve_in_usd < 50,000`.
- **L2 THIN_FOR_AMOUNT**: `total_reserve_in_usd < 200 × paymentUsd`.
- **L3 STALE_TRADES**: `now − last_trade_timestamp > 3600`.
- **L4 BONDING_CURVE**: `launchpad_details.completed === false`.
- **L4b HONEYPOT**: `is_honeypot === true` (from token info; `"unknown"` is not a stop).
- **L5 HIGH_PRICE_IMPACT**: Jupiter `/build` `priceImpactPct` > 0.01 (1%). (`/order` reports `priceImpact` in
  percentage points instead, so don't mix them.)
- **L6 RATE_MISMATCH**: `(inAmount/10^dec × cgPriceUsd) / (usdcTarget/10^6) − 1 > 3%`, meaning the swap costs more
  than 3% over CoinGecko's market value.
- **L7 NO_ROUTE**: `/build` returned 400 "No routes found" (retry once without `maxBytes` to tell size from liquidity).
- **B1 NOT_ENOUGH_BALANCE**: the sized `inAmount > spendable`.
- **B2 NEED_SOL_FOR_FEES**: `lamports < FEE_RESERVE_LAMPORTS` (plus the swap amount when paying with SOL).
Cautions (shown, payment allowed): **C1** `gt_score < 30`, **C2** `gt_verified === false`, **C3** `freeze_authority` present.

Why these numbers (copy this into the README, "How CoinGecko API is used"):
- A demo payment is $10 to $100. In a constant-product pool, price impact is roughly trade size ÷ the reserve on
  one side. With ≥ $50k total reserve (~$25k a side), a $100 trade moves the price about 0.4%, inside the 1% L5
  budget. L2 scales the floor for bigger payments.
- L1 to L4 use CoinGecko **before** any quote. They're cheap, explainable in one sentence, and they stop the
  classic "memecoin with a $5k pool" case. The official CoinGecko docs example token SORACAT (reserve ≈ $5.2k,
  launch curve 2% complete) would be stopped by L1 and L4.
- L5 and L6 are the live, amount-specific check from the actual route. L6 cross-checks Jupiter against
  CoinGecko so a manipulated or broken pool can't overcharge the shopper.
- All thresholds live in one config file and are unit-tested at their boundaries (just below, equal, just above).

UX copy for each code is in `references/ux-copy.md`. Rules: one sentence, no jargon, name the amount in the
merchant's currency, and always offer the next action ("Try SOL or USDC instead").

**GATE 4:** `tests/unit/liquidity.test.ts` covers every code at its boundaries. The fixture "thin token" (built
from the documented SORACAT example) gives `stop` + `[THIN_LIQUIDITY, THIN_FOR_AMOUNT, BONDING_CURVE]`.
The SOL fixture gives `go`.

---

## Phase 5: Quote, build, simulate (load `references/jupiter-solana.md` now)

### 5.1 Paths
- **direct-usdc**: `inputMint === USDC_MINT`. No Jupiter. Instructions: CU limit, CU price, `transferChecked`
  (shopper USDC ATA to merchant USDC ATA, amount `usdcTargetAtomic`, decimals 6, plus the **reference** as an extra
  read-only account), memo.
- **swap** (any other token, including SOL): Jupiter `/build` + our transfer + memo in **one** v0 transaction.

### 5.2 Sizing the input (ExactIn only. `/order` documents `swapMode` as `ExactIn` only, so don't rely on ExactOut)
```ts
// all bigint; cgPriceUsd is Decimal
const bufferBps = BigInt(slippageBps + 30);                 // slippage + 0.30% fee/rounding cushion
let x = ceilDiv(
  usdcTarget * 10n ** BigInt(dec) * (10_000n + bufferBps),
  toScaledBigint(cgPriceUsd, 6) * 10_000n                    // price scaled by 1e6 to match USDC atomic
);
for (let i = 0; i < 4; i++) {
  if (x > spendable) return stop("NOT_ENOUGH_BALANCE", { needAtomic: x });
  const b = await jupiter.build({ inputMint, outputMint: USDC_MINT, amount: x.toString(), taker: wallet, slippageBps, maxBytes: 900 });
  const minOut = BigInt(b.otherAmountThreshold);
  if (minOut >= usdcTarget) return { build: b, inAmount: x };
  x = ceilDiv(x * usdcTarget * 10_050n, minOut * 10_000n);  // scale up proportionally + 0.5%
}
return stop("PRICE_MOVING");                                  // couldn't converge, ask to retry
```
Then apply L5 (price impact) and L6 (CG deviation) to the chosen build.

### 5.3 Jupiter `/build` request (server, `src/lib/jupiter/client.ts`)
`GET https://api.jup.ag/swap/v2/build` with header `x-api-key: ${JUPITER_API_KEY}` and query
`inputMint, outputMint=USDC, amount (input base units), taker=<shopper>, slippageBps, maxBytes=900`
(`wrapAndUnwrapSol` defaults to true). Don't pass `destinationTokenAccount`: output lands in the
**shopper's** USDC ATA, and our `transferChecked` then moves exactly the target to the merchant.
Response fields used: `inAmount, outAmount, otherAmountThreshold, slippageBps, priceImpactPct (decimal ratio string),
routePlan[], computeBudgetInstructions[], setupInstructions[], swapInstruction, cleanupInstruction|null,
otherInstructions[], tipInstruction|null (must be null since we don't send tipAmount), addressesByLookupTableAddress,
blockhashWithMetadata { blockhash: number[], lastValidBlockHeight }`.

### 5.4 Instruction order (from Jupiter "Common Instructions")
1. `setComputeUnitLimit` (ours, from simulation) 2. `computeBudgetInstructions` (Jupiter CU price)
3. `setupInstructions` 4. **ours:** `createAssociatedTokenIdempotent(payer=shopper, owner=shopper, mint=USDC)`
5. `swapInstruction` 6. **ours:** `transferChecked(source=shopperUsdcAta, mint=USDC, destination=merchantUsdcAta,
authority=shopper, amount=usdcTarget, decimals=6)` + reference account appended as `READONLY`
7. `cleanupInstruction` (if any; it unwraps wSOL back to the shopper) 8. `otherInstructions`
9. **ours:** memo `anypay:<paymentId>:<attemptId>`

Build with kit: `createTransactionMessage({ version: 0 })` → fee payer = shopper (`createNoopSigner(shopper)` for
the transfer authority) → lifetime from `blockhashWithMetadata` (convert the byte array with
`getBase58Decoder().decode(Uint8Array.from(blockhash))`) or from our own `getLatestBlockhash({commitment:"confirmed"})`
(pick one and store its `lastValidBlockHeight`) → append instructions →
`compressTransactionMessageUsingAddressLookupTables(msg, alts)` → `compileTransaction` →
`getBase64EncodedWireTransaction`. Full code: `references/jupiter-solana.md` §3.

Size: serialize and assert `≤ 1232` bytes. If over, lower `maxBytes` by the overflow and rebuild (max 2 tries).
Then fall back to **Plan B** (below). **Never split into two transactions.**

Plan B (still one transaction): `/build` with `destinationTokenAccount = merchantUsdcAta` and no `transferChecked`.
The merchant gets ≥ target (the surplus goes to the merchant), and the reference rides on the memo instruction's
account list. The UI copy must then say "Includes up to X% price buffer". Only use Plan B if Plan A can't fit.

### 5.5 `inspectTx()` (pure, `src/lib/solana/inspectTx.ts`). Run on the unsigned tx and again on the signed one
Decompile (`getCompiledTransactionMessageDecoder` + `decompileTransactionMessageFetchingLookupTables`) and assert:
- Fee payer and the **only** required signer is the shopper.
- Top-level program IDs ⊆ allowlist {ComputeBudget, System, Token, Token-2022, ATA, Memo, **pinned Jupiter program**}.
- Exactly one `transferChecked` (Token program) with destination = `findAssociatedTokenPda(merchant, USDC, TOKEN)`,
  mint = USDC, amount = `usdcTargetAtomic`, decimals = 6, authority = shopper, and the reference account present.
  (Plan B: none, and the swap's destination must be the merchant ATA.)
- No `Approve`, `ApproveChecked`, `SetAuthority`, or System `Assign`. `CloseAccount` only where owner = shopper and
  destination = shopper. System `Transfer` only from the shopper to the shopper's own wSOL ATA (wrap).
- Exactly one memo equal to the attempt memo. CU limit ≤ 1,400,000. CU price ≤ `MAX_CU_PRICE_MICROLAMPORTS` (e.g. 2,000,000).
Any violation throws `UNSAFE_TX` and the attempt is `rejected`. That's a bug or an upstream change, so log it loudly.

### 5.6 Simulation before signing (`src/lib/solana/simulate.ts`)
1. Simulate with CU limit 1,400,000, `sigVerify:false`, `replaceRecentBlockhash:true`, commitment `confirmed`,
   `accounts: { encoding:"base64", addresses:[merchantUsdcAta] }`.
2. `value.err` must be `null`, else map it (see the debug runbook) to a user code and stop.
3. Decode the returned merchant ATA data (token account layout, `getTokenDecoder()` from `@solana-program/token`)
   and assert `postAmount − preAmount === usdcTargetAtomic` (`preAmount` from `getTokenAccountBalance` just before).
4. Set the CU limit to `min(ceil(unitsConsumed × 1.2), 1_400_000)`, rebuild, re-serialize, and store `unsignedTxBase64`,
   `messageSha256`, `lastValidBlockHeight` and `quoteExpiresAt = now + 30 s`.

**GATE 5:** unit tests for sizing (converges, NOT_ENOUGH_BALANCE, PRICE_MOVING), `inspectTx` (a good tx passes;
injected Approve, wrong recipient, wrong amount, extra signer, unknown program each fail), and builder size ≤ 1232.
`pnpm dryrun` (mainnet, **simulate only**, `DRYRUN_SHOPPER=<your public address>`) prints: route, inAmount,
minOut ≥ target, priceImpact, simulated merchant delta === target, tx bytes. No signing key is used.

---

## Phase 6: Sign, submit, confirm

Client (`PayButton.tsx`):
```ts
const tx = VersionedTransaction.deserialize(Buffer.from(transactionBase64, "base64"));
const signed = await signTransaction!(tx);   // from useWallet(); never signAndSendTransaction
await fetch(`/api/payments/${id}/attempts/${aid}/submit`, { method:"POST", headers:{ "content-type":"application/json" },
  body: JSON.stringify({ signedTransactionBase64: Buffer.from(signed.serialize()).toString("base64") }) });
```
- If `signTransaction` is undefined (the wallet doesn't support it), show "This wallet can't sign here. Try Phantom,
  Solflare or Backpack." Handle `WalletSignTransactionError` / user rejection, then cancel the attempt and return to the token list.
- Disable the Pay button while the attempt is in flight. Show a countdown to `quoteExpiresAt`.

Server submit (`attempts/[aid]/submit/route.ts`):
1. zod-validate the body; the base64 is ≤ 1700 bytes decoded.
2. The attempt must be `awaiting_signature`, `now ≤ quoteExpiresAt`, and the payment not confirmed or expired.
3. Decode with `getTransactionDecoder()`. **`sha256(messageBytes) === attempt.messageSha256`**, otherwise
   `WALLET_MODIFIED_TX` (see the runbook: some wallets add instructions in sign-and-send flows; we use signTransaction).
4. Verify the shopper's signature is present and valid (`verifySignature` with the shopper address over `messageBytes`).
5. `inspectTx()` again. Simulate again with `sigVerify:true, replaceRecentBlockhash:false`.
6. `signature = getSignatureFromTransaction(tx)`. Persist `signedTxBase64` + `signature` **before** sending, so
   a crash after sending is recoverable.
7. `sendTransaction(base64, { encoding:"base64", skipPreflight:false, maxRetries:0n, preflightCommitment:"confirmed" })`.
   Then status `submitted`.

Status endpoint (`status/route.ts`, called by the browser every 1.5 s; serverless-friendly, no websockets):
1. If `submitted`: `getSignatureStatuses([sig], { searchTransactionHistory:false })`.
   - `confirmationStatus` `confirmed`/`finalized` with `err === null`: run `verifyPayment()`.
   - `err !== null`: `failed` with the mapped code. **The UI shows "Payment failed, nothing was charged"** only
     if the shopper's token balance is unchanged, else "Payment failed. Any network fee was used." (A
     failed transaction still costs the fee, never the payment.)
   - `null`: if `getBlockHeight() > lastValidBlockHeight`, then `failed` / `BLOCKHASH_EXPIRED` (not landed, safe to
     retry). Otherwise rebroadcast `signedTxBase64` (`skipPreflight:true`) at most once per 2 s.
2. Reconciliation (also on page load): for any attempt with a `referenceAddress` that isn't confirmed or failed,
   `getSignaturesForAddress(reference, { limit: 5 })`. If a signature is found, adopt it and verify.

**GATE 6:** integration tests on localnet cover submit, confirm, verify for direct-usdc; tampered message gives
`WALLET_MODIFIED_TX`; an expired quote gives `QUOTE_EXPIRED`; a not-landed transaction after blockhash expiry gives
`failed` + retry allowed; a double submit returns the same signature.

---

## Phase 7: On-chain verification (`src/lib/solana/verify.ts`). The only path to "paid"

```ts
const tx = await rpc.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "jsonParsed" }).send();
// ok only if ALL hold:
tx !== null && tx.meta && tx.meta.err === null
const keys = [...tx.transaction.message.accountKeys.map(k => k.pubkey), ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
keys.includes(attempt.referenceAddress)
const pre  = tx.meta.preTokenBalances?.find(b => b.owner === merchant && b.mint === USDC)?.uiTokenAmount.amount ?? "0";
const post = tx.meta.postTokenBalances?.find(b => b.owner === merchant && b.mint === USDC)?.uiTokenAmount.amount;
post !== undefined && BigInt(post) - BigInt(pre) >= BigInt(payment.usdcTargetAtomic)   // Plan A: expect ===
memoFound(tx, attempt.memo)                       // a parsed spl-memo instruction whose value equals attempt.memo
tx.transaction.signatures[0] === signature        // fee payer = shopper
```
- When everything holds: store `paidSignature`, `paidSlot`, `blockTime`, then status `confirmed`. Optionally mark it
  `finalized` later. The receipt shows "Confirmed" immediately and "Finalized" when it is.
- If the tx succeeded but the merchant delta < target (should be impossible with Plan A): status `failed`, code
  `VERIFY_MISMATCH`, UI: "We couldn't confirm the merchant received the full amount. Don't pay again. Reference
  <short id>." Log everything. **Never** show paid.
- **Swap ok / transfer failed, or the reverse:** impossible by construction, since one atomic transaction means both or
  neither. If someone later splits transactions, this module must fail the payment unless the merchant delta is proven.

**GATE 7:** unit tests on recorded `getTransaction` fixtures: success; `meta.err` set; merchant delta short by 1
atomic unit; reference missing; memo wrong; merchant ATA appearing only in `loadedAddresses` (ALT). Only the first
gives `ok`.

---

## Phase 8: UI (newbie-first)

- `NetworkBanner`: "Mainnet: real money, small amounts" (amber) or "DEVNET: test funds only" (blue). Always visible.
- Checkout header: merchant name, **₦15,000**, "≈ 11.00 USDC to the merchant", rate line "1 USDC = ₦1,363.32 ·
  Data by CoinGecko API" (linked), and "Price held for 9:41".
- Connect wallet: `WalletMultiButton`. After connecting, the token list renders with a skeleton while loading.
- Token row: logo (allowlisted host or initials), symbol + short mint (`EPjF…Dt1v`), balance in token and in
  fiat, badge **Can pay** (green) / **Careful** (amber, with reason) / **Can't pay** (grey, with reason). Stop rows
  are disabled and show the one-sentence reason inline (no hover-only tooltips, since mobile matters).
- Review step (after the attempt is created): "You pay ≈ 0.1501 SOL · Merchant gets 11.00 USDC · Network fee
  ≈ 0.00001 SOL · Any extra USDC stays in your wallet · Quote valid 0:28". One button: **Pay ₦15,000**.
- Status panel: Waiting for your wallet… → Sending… → Confirming on Solana… → **Paid** (only after verify) with
  Solscan link, or **Didn't go through** + reason + "Try again".
- Receipt page: amounts, token, signature (Solscan `https://solscan.io/tx/<sig>`, add `?cluster=devnet` on devnet),
  time in the merchant's locale, attribution.
- Accessibility: buttons ≥ 44 px, contrast AA, `aria-live="polite"` on the status panel, works at 360 px wide.
- Attribution component on every screen that shows a CoinGecko number, linked as in `hackathon-rules.md`.

**GATE 8:** Playwright E2E (fixture mode) passes the scripted flows in `references/smoke-tests.md` §A.4, and Lighthouse
mobile accessibility ≥ 90 on `/pay/[id]`.

---

## Phase 9: Security (apply while building; audited in Phase 11)
- Keys server-only, behind `import "server-only"`. `scripts/check-bundle-secrets.sh` greps `.next/static` for
  `COINGECKO`, `x-cg-pro`, `JUPITER_API`, the RPC host, and the literal key values from `.env.local`. It fails on any hit.
- Headers (`next.config` `headers()`): CSP `default-src 'self'; img-src 'self' data: https://coin-images.coingecko.com
  https://assets.geckoterminal.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  (add what the wallet adapter needs, then test with Phantom and Solflare), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- CORS: `/api/*` is same-origin only (no `Access-Control-Allow-Origin` header). Reject a cross-site `Origin` on POST.
  (A future Solana Pay transaction-request endpoint would need an explicit, separate CORS policy. Out of scope.)
- RPC: a keyed URL server-side only. Use a separate public RPC for the wallet adapter `ConnectionProvider` (the
  client doesn't need RPC for our flow).
- Inputs: zod everywhere; addresses via `isAddress`; amounts via regex; payment ids `^[A-Za-z0-9_-]{22}$`.
- Per-IP rate limits: tokens endpoint 20/min, attempts 10/min, submit 10/min, create payment 10/min (admin).
- Payment links carry **only** the id. No amount, recipient or redirect in the URL. Unknown query params are ignored. No redirects.
- Drainer-style risks: `inspectTx()` + simulation + the fixed merchant from config + the message-hash check. The
  UI shows the exact token amount and recipient name before signing. We never request `signMessage` or `signAllTransactions`.
- XSS: React escaping only; no `dangerouslySetInnerHTML`; token strings truncated to 32 chars and stripped of control
  and RTL-override characters (`/[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g`).
- Admin: `/merchant/new` requires `MERCHANT_ADMIN_TOKEN` (compare with `crypto.timingSafeEqual`). It's a demo
  convenience, not an account system.
- Supply chain: exact pins, `pnpm audit --prod`, review `pnpm why @solana/web3.js` (only 1.99.0 on the client), no
  postinstall scripts from unknown packages (`pnpm config set ignore-scripts true` for CI, then whitelist).

---

## Phase 10: Tests and smoke tests (load `references/smoke-tests.md`)
Implement §A (automated: unit, msw integration, localnet, mainnet dry-run simulate-only, Playwright) and run §B (the
manual mainnet script) yourself up to the point where a human must sign. Write the manual results table into
`docs/smoke-results.md` with date, signature links and pass/fail. Abiodun performs the signing steps.

**GATE 10:** `pnpm preflight` passes: typecheck, lint, unit, integration, e2e (fixture), localnet, dryrun,
secrets, bundle secrets, audit. Every §B row is marked PASS with a Solscan link where relevant.

---

## Phase 11: Audit (load `references/audit-checklist.md`)
Go through every item. Fix or justify each finding in `docs/audit.md`, with severity and a file:line reference.
Must-pass items: no secrets anywhere in git history (`git log -p | scripts/check-secrets.sh --stdin`), the
never-look-paid tests, `inspectTx` negative tests, the newbie test (a friend who's new to crypto pays with no help,
on a recording), the CG-is-core test, and the Solana-is-meaningful test.

---

## Phase 12: Debugging (load `references/debug-runbook.md` when anything fails)
Always: reproduce with a fixture or `pnpm dryrun`, read the **simulation logs** (`value.logs`), map the error with
`src/lib/solana/errors.ts`, add a regression test, then fix. Never "fix" by loosening `inspectTx`, the liquidity
thresholds or verification without logging the decision in `docs/decisions.md`.

---

## Phase 13: Demo, README, submission (load `references/demo-and-submission.md`)
Write `README.md`, `docs/demo-script.md`, `docs/submission.md` (draft answers), and capture 2–4 screenshots into
`docs/screenshots/`. Record nothing and submit nothing yourself. Leave clear human steps.

---

## Definition of done
- [ ] A fresh clone, then `pnpm i`, `cp .env.example .env.local` (fill 6 values), `pnpm dev`, works by following only the README.
- [ ] A merchant creates a ₦15,000 link. The shopper pays with SOL on **mainnet**. The merchant wallet shows +exact
      USDC target, the receipt links to Solscan, and verification passed (logged).
- [ ] The direct-USDC path works (mainnet, and devnet with the DEVNET banner).
- [ ] A thin token is listed with **Can't pay** and a one-sentence reason. It can't be selected, and the API refuses it too.
- [ ] A failed or expired transaction never shows Paid (tests + manual §B rows 3, 4).
- [ ] Wallet disconnect mid-flow, quote expiry, an unsupported token, and RPC/CG/Jupiter 429 are all handled with plain copy.
- [ ] Every screen with a CoinGecko figure shows "Data by CoinGecko API" (linked).
- [ ] No secrets in git history, the client bundle, logs, screenshots or the video. `.env.example` is complete.
- [ ] `pnpm preflight` is green. `docs/audit.md` has no open High/Critical items.
- [ ] README has setup, How CoinGecko API is used, How Solana is used, 2–4 screenshots, the liquidity thresholds
      and why, "built from 1 Dec 2026", and the live demo URL.
- [ ] Demo video script ≤ 3:00 is written. `docs/submission.md` has every Earn field drafted. The human steps for
      recording and submitting are listed. Nothing was submitted by the agent.
- [ ] All of it is done before **15 Dec 2026 23:59 UTC**, with a feature freeze on 13 Dec.
