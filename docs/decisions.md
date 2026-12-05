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

## 2026-12-05 (stage 2: integration tests)

Writing the smoke-tests §A.2 integration tests against the real services (fake RPC, msw for CoinGecko and
Jupiter, in-memory store) found five bugs that would have broken a live payment. Each is fixed with a regression test in
`tests/integration/payments.flow.test.ts`:

1. **Payment never reached `awaiting_signature`.** `createAttempt` applied only `START_ATTEMPT`, leaving the payment in
   `quoting`. `submitAttempt` then threw `IllegalTransitionError` on `SIGNED_SUBMIT`. It now applies
   START_ATTEMPT, QUOTE_OK, LIQ_PASS.
2. **Reference address was the string `"[object CryptoKey]"`.** `generateKeyPair().publicKey.toString()` is not an
   address, so every attempt failed with an address error. Now uses `getAddressFromPublicKey`.
3. **Changing token or retrying after a lapsed quote returned `ATTEMPT_IN_FLIGHT`.** `canStartAttempt` only allows
   `created|failed`. A new attempt now cancels the unsigned `awaiting_signature` attempt first
   (USER_REJECTED, back to `created`). A `submitted` attempt still blocks, as before.
4. **SOL was always "Can't pay" in the token list.** SOL is priced through the wrapped-SOL mint, which is not a token
   account, so it was never queried. It is now always included in the CoinGecko lookups.
5. **SOL and USDC are blocked by the stale-trade rule.** CoinGecko omits `last_trade_timestamp` for the deepest pools
   and a null was treated as stale. A missing timestamp is now treated as stale only when the reserve is below
   `LIQ.DEEP_POOL_RESERVE_USD` ($1M).

Also: same `Idempotency-Key` with a different body now returns 409 `IDEMPOTENCY_KEY_REUSED` (§A.2); re-submitting the
exact same signed bytes returns the same signature without sending again; `tests/setup.ts` pins the mainnet
defaults so a developer's shell env (e.g. `SOLANA_CLUSTER=devnet`) cannot change test results.

### Deviations from smoke-tests §A.2 (tests follow the implemented API)
- A thin token returns 422 `TOKEN_STOP` with the reasons in `error.detail` (e.g. `THIN_LIQUIDITY`), not a top-level
  `THIN_LIQUIDITY` code. No `rejected` attempt row is stored; the payment stays `created`.
- Submit after quote expiry is 410 `QUOTE_EXPIRED` (spec says 409); a tampered message is 422 `WALLET_MODIFIED_TX`
  (spec says 400).
- The token list sorts go before caution before stop, then by USD value (so SOL can precede USDC).
- SORACAT graduated and now has a null CoinGecko price, so it returns `NO_PRICE`. The thin-pool case is covered by a
  synthetic `THINCOIN` fixture ($800 reserve).

## Stage 5: scan to pay (2026-12-05)

- **No wallet connection at all** (owner's call). Checkout is a Solana Pay transaction request; there is no fallback connect button.
- **Token list without balances.** Without a wallet we can't read holdings, so the page offers USDC, SOL and a short catalog (`src/config/tokens.ts`; devnet: SOL only) plus any pasted mint, each with a live CoinGecko verdict and an estimate. Balance problems surface when the wallet scans, as a wallet-displayed message (`NOT_ENOUGH_BALANCE`, `TOKEN_NOT_IN_WALLET`).
- **The wallet submits.** The server-side submit path (message-hash check, post-sign `sigVerify` simulation, `send`, rebroadcast, blockhash-expiry failure) is removed. Payments are found with `getSignaturesForAddress(reference)` and confirmed only by `verifyPayment`. `getSignatureStatuses` now searches history, because a tx found by reference has landed.
- **Verify against the attempt's target**, not the payment's current one: the rate lock can refresh between quotes, and a replaced quote that lands must be judged by what it was built for.
- **Re-scan rules:** same wallet + token + live quote → same tx; otherwise replace (old reference watched 10 min); refuse once anything has landed.
- **Errors for wallets** are HTTP 4xx/5xx with `{ message, error: { code } }`; the spec says wallets must handle error responses, and `message` is the field wallets show.
