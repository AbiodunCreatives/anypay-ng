# Smoke tests: automated + manual

## A. Automated

### A.0 Fixtures (`tests/fixtures/`)
- `scripts/record-fixtures.ts` calls each CoinGecko endpoint and one Jupiter `/build` live (server key), and **strips headers**.
  It replaces the wallet address with a placeholder if it's the shopper's, and writes pretty JSON. It must never write the key: the script
  asserts that no fixture contains `process.env.COINGECKO_API_KEY` / `JUPITER_API_KEY` before saving.
- Synthetic fixtures built from the **documented examples** (so they're valid even before the key arrives):
  - `cg/tokens-multi.sol-wojak-soracat.json`: SOL (reserve 1e9, completed launch n/a), WOJAK (reserve ≈ 327k, completed), SORACAT
    (reserve ≈ 5.2k, `completed:false`, volume 0, last trade 2025-10). Shape = `data[]` + `included[]` as in `coingecko-api.md` §4.
  - `cg/simple-price.usdc-ngn.json`: `{"usd-coin":{"ngn":1363.32,"last_updated_at":<now>}}`
  - `cg/simple-price.stale.json`: same with `last_updated_at = now − 3600`
  - `cg/wallet-balances.shopper.json`: SOL native, USDC, WOJAK, SORACAT, one unpriced mint (`price_usd:null`)
  - `cg/error-429.json`, `cg/error-10005.json` (`{"status":{"error_code":10005,"error_message":"..."}}`)
  - `jup/build.sol-usdc.json`: realistic shape from `jupiter-solana.md` §1 (instructions can be placeholders for unit tests;
    **integration** uses a recorded one)
  - `jup/build.no-route.400.json`: `{"error":"No routes found"}`
  - `rpc/getTransaction.success.json`, `.meta-err.json`, `.short-by-one.json`, `.no-reference.json`, `.wrong-memo.json`, `.alt-merchant.json`

### A.1 Unit (vitest). Expected assertions
| Test | Assertion |
|---|---|
| fiat→USDC | `15000 NGN @ 1363.32` gives `usdcTargetAtomic === 11002553n` (15000/1363.32 = 11.00255259…, ceil at 6 dp = 11.002553) |
| rounding up | any non-terminating division rounds **up** at the 6th decimal |
| amount validation | rejects `"0"`, `"-1"`, `"1e5"`, `"15000.123"`, `"abc"`, > MAX |
| formatUnits | `formatUnits(1500000000n, 9) === "1.5"`, no float error on `123456789123456789n` |
| liquidity boundaries | reserve 49,999.99 gives THIN_LIQUIDITY. 50,000 gives pass L1. multiple 199.99× gives THIN_FOR_AMOUNT. last trade 3601 s gives STALE |
| SORACAT fixture | verdict `stop`, reasons ⊇ `[THIN_LIQUIDITY, THIN_FOR_AMOUNT, BONDING_CURVE]` |
| SOL fixture | verdict `go` |
| unpriced mint | `stop` / `NO_PRICE` |
| impact | `/build priceImpactPct "0.0101"` gives HIGH_PRICE_IMPACT. `"0.0099"` passes |
| deviation | cost 3.01% over CG gives RATE_MISMATCH |
| sizing | converges in ≤ 4 iterations with `otherAmountThreshold ≥ target`. Returns NOT_ENOUGH_BALANCE when `x > spendable` |
| state machine | every legal transition from the SKILL §2.3 table. Every illegal one throws. `submitted` + TTL stays `submitted` |
| inspectTx | good tx passes. Each of these **throws UNSAFE_TX**: an extra Approve, SetAuthority, wrong merchant ATA, amount −1, decimals 9, a second signer, an unknown program, a missing memo, a missing reference, CloseAccount to a non-shopper |
| verifyPayment | only `success` is `ok`. `meta-err`, `short-by-one`, `no-reference`, `wrong-memo` are not ok. `alt-merchant` (merchant ATA via lookup table) is ok |
| CG client | 429 then 200 retries and succeeds. 3× 429 gives `CG_UNAVAILABLE`. 10005 on wallet balances gives the RPC fallback. Stale rate gives `RATE_STALE`. Key never appears in a thrown error or a log line (spy on logger) |
| sanitize | the token name `"<img src=x onerror=alert(1)>"` renders as text. RTL override characters are stripped |

### A.2 Integration (msw + in-memory store, route handlers called directly)
| Flow | Expected |
|---|---|
| Create payment with the same `Idempotency-Key` twice | same id. Different body gives 409 |
| Create payment with no admin token | 401 |
| Tokens endpoint, shopper fixture | USDC first, SOL `go`, SORACAT `stop` with the copy key, unpriced `stop` |
| Attempt with SORACAT | 422 `{code:"THIN_LIQUIDITY"}`, payment back to `created`, attempt `rejected` |
| Attempt with SOL (mock Jupiter + mock RPC simulate) | 200 with `transactionBase64`. Payment `awaiting_signature` |
| Submit after `quoteExpiresAt` | 409 `QUOTE_EXPIRED`. Nothing sent (spy `sendTransaction` called 0 times) |
| Submit with a tampered message | 400 `WALLET_MODIFIED_TX`. Nothing sent |
| Submit twice with the same bytes | the same signature. `sendTransaction` first call only (rebroadcasts are separate) |
| Second attempt while one is `submitted` | 409 `ATTEMPT_IN_FLIGHT` |
| Status: RPC returns `err` | payment `failed`. The public view never contains `paid:true` |
| Status: null + block height past | `failed` / `BLOCKHASH_EXPIRED`, retry allowed |
| Status: confirmed + verify mismatch | `failed` / `VERIFY_MISMATCH`, **not** confirmed |
| Status: confirmed + verify ok | `confirmed`. Receipt has the signature |
| Payment past `expiresAt` (no submitted attempt) | `expired`. New attempts 410 |

### A.3 Localnet (real chain, no Jupiter)
`pnpm localnet` starts `solana-test-validator --reset --quiet` (Agave CLI). The script then:
1. generates shopper + merchant keypairs **in memory** (never written to the repo), airdrops 2 SOL each;
2. creates a 6-decimal mint "lUSDC", ATAs for both, mints 100 lUSDC to the shopper;
3. runs the app services with `SOLANA_CLUSTER=localnet`, `USDC_MINT=<lUSDC>`, `SOLANA_RPC_URL=http://127.0.0.1:8899`.
Tests:
| Test | Expected |
|---|---|
| direct-usdc happy path (sign with the in-memory keypair in the test) | merchant +exact target. `verifyPayment.ok`. Status `confirmed` |
| shopper with 0 lUSDC | pre-sign simulation fails, NOT_ENOUGH_BALANCE, nothing sent |
| merchant ATA missing | create payment gives `MERCHANT_NOT_READY` |
| a valid signed transfer **to the wrong recipient** submitted for the attempt | `WALLET_MODIFIED_TX` / `UNSAFE_TX` |
| let the blockhash expire (sign, wait > 150 slots, submit) | `QUOTE_EXPIRED` or not landed, then `failed`, never confirmed |
| crash after send (kill the status loop) then reconcile via reference | the attempt is adopted and verified |

### A.4 E2E (Playwright, `PAYMENTS_MODE=fixture`, `NEXT_PUBLIC_E2E=1`)
A test-only wallet adapter (`E2EWalletAdapter`, compiled only when `NEXT_PUBLIC_E2E=1`) signs with an in-memory keypair or returns
scripted errors.
| Spec | Steps | Expected on screen |
|---|---|---|
| happy NGN→SOL→USDC | open link, connect, pick SOL, Pay, status mock: confirmed+verified | "Paid ✓", receipt with signature, attribution visible |
| thin token rejected | pick SORACAT | row disabled, the "trading pools" sentence visible, Pay button absent |
| failed swap not paid | status mock `meta.err` | "didn't go through", **no** "Paid" text anywhere (`expect(page.getByText(/paid/i)).toHaveCount(0)` except the label in the history) |
| quote expiry | fake timers 31 s | "This quote ran out" + button. Submit not called |
| wallet disconnect | disconnect during review | "Your wallet disconnected… Nothing was sent". The attempt is cancelled |
| user rejects | adapter throws `WalletSignTransactionError` | "You cancelled in your wallet" |
| unsupported token | wallet holds an unpriced mint | "Can't pay": "can't find a live price" |
| mobile 360 px | the same happy path at a 360×740 viewport | no horizontal scroll, buttons ≥ 44 px |

### A.5 Mainnet dry-run (read-only, `pnpm dryrun`)
`DRYRUN_SHOPPER=<a public address you control with SOL>`: create an in-memory payment of ₦1,500, size + `/build`, build the transaction,
`inspectTx`, simulate (`sigVerify:false`, `replaceRecentBlockhash:true`). Print the route labels, inAmount, minOut, priceImpactPct, CU, size,
and the simulated merchant delta. **Assert:** `minOut ≥ target`, `delta === target`, `size ≤ 1232`, inspect passes. It **never sends** and
uses no private key. Also run it with a known thin mint and expect a stop before `/build`.

## B. Manual mainnet script (Abiodun signs; the agent prepares and records results in `docs/smoke-results.md`)
Setup: deployed URL or `pnpm dev`, `SOLANA_CLUSTER=mainnet`, merchant wallet with a USDC ATA, a shopper wallet in Phantom with ~$15 SOL,
~$2 USDC, a tiny memecoin, and ≥ 0.02 SOL. Note the merchant's USDC balance before each row (Solscan or the wallet).

| # | Scenario | Steps | Expected (all must hold) |
|---|---|---|---|
| 1 | **Happy path NGN→SOL→USDC** | Merchant creates ₦1,500 (keep it small). Open the link in a new browser, connect Phantom, pick SOL, Pay, approve | The review shows SOL amount, merchant USDC, rate + attribution. Status goes Sending, Confirming, Paid ✓ in < 30 s. The merchant USDC balance rises by **exactly** the shown amount (Solscan "Token balance change"). The receipt's Solscan tx shows one tx with a swap + transfer + memo `anypay:<id>:<aid>` |
| 2 | **Thin token rejected** | On a new link, connect a wallet holding the memecoin | That token shows "Can't pay" with a plain reason. Can't be selected. A direct API call `POST /attempts {inputMint:<thin>}` returns 422 |
| 3 | **Failed swap doesn't show paid** | Set `DEBUG_FORCE_SLIPPAGE_BPS=0` and `DEBUG_SKIP_PRESIGN_SIM=1` (**dev-only flags, refused in production**), pay with SOL; or pay from a wallet that spends the SOL in another tab between review and approval | The transaction fails on chain or fails simulation at submit. UI: "didn't go through". The merchant balance is unchanged. The receipt page returns 404/"not paid". The store shows `failed` |
| 4 | **Quote expiry** | Create an attempt, wait 35 s, then approve | The UI shows "quote ran out" before approval, or submit returns `QUOTE_EXPIRED`. Nothing sent (no new signature on Solscan for the shopper) |
| 5 | **Wallet disconnect** | At the review step, disconnect in Phantom | The UI shows the reconnect message, the attempt is cancelled, no transaction. Reconnect and the flow can restart |
| 6 | **Unsupported token** | A wallet with an unpriced or unknown SPL token | "Can't pay": "can't find a live price". No quote call made (check server logs: 0 Jupiter calls for that mint) |
| 7 | **Merchant receives USDC** (direct) | Pay a ₦500 link with USDC | Merchant +exact USDC. No swap instruction in the tx. Verified |
| 8 | Double-tab | Open the same link in 2 tabs and pay in tab A; tab B tries | Tab B shows "already being confirmed", then "already complete". The merchant is paid once |
| 9 | Refresh mid-confirm | Refresh during "Confirming…" | After reload the status resumes and ends Paid ✓ (reconciliation) |
| 10 | Newbie test | Someone new to crypto gets the link and a funded wallet, no instructions | Pays without asking a question (record the time and any confusion in `docs/smoke-results.md`) |

Record per row: date-time (UTC and WAT), result, signature link, notes. Any FAIL blocks release.
