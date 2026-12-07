# AnyPay NG — security & compliance audit (Stage 3)

Date: 2026-12-05 · Branch: `finish-hackathon` · Checklist: `.kiro/skills/pay-any-token-checkout/references/audit-checklist.md`
Severity: Critical (funds/keys at risk, or DQ) · High (wrong payment state, broken core flow) · Medium · Low.

**Result: no Critical or High findings open.** Three issues (one High, two Medium) were found and fixed in this pass.
Items marked **needs you** can only be proven with live keys, a wallet, or the deployed site.

## Stage 5: scan to pay (Solana Pay transaction request), 2026-12-05

Wallet connect is removed. The shopper picks a token, scans `solana:<https://…/api/solana-pay/<paymentId>?token=<mint>>` (or taps "Open in wallet"), and approves one transaction in their own wallet, which submits it. New surface and how it is handled:

| ID | Sev | Threat | Handling |
|---|---|---|---|
| SP-1 | Medium | The endpoint must accept cross-origin calls from wallets, so the browser origin guard can't apply | Exempt from `hasForeignOrigin` only on `/api/solana-pay/*`. Open CORS (`*`), no cookies or sessions read, `Cache-Control: no-store`. Inputs are only the path id (nanoid regex), `token` (base58 address) and `{account}` (base58 address, body ≤ 1 KB). Rate limits: GET 60/min/IP, POST 10/min/IP and 30/min per payment. The tx is built only for the posted account as fee payer and signer, so a stranger who scans gets a tx only they can sign |
| SP-2 | Medium | Anyone who can see the QR can scan it and replace the shopper's quote (griefing) | A new scan cancels the unsigned quote but its reference stays watched for 10 minutes, so a tx the shopper already approved is still found and credited. Per-payment POST cap bounds the churn. Residual: the shopper may need to scan again |
| SP-3 | Medium | Double payment: the shopper approves an old quote and a new one | Before building, the server checks earlier references on chain and refuses (`ATTEMPT_IN_FLIGHT` / `ALREADY_PAID`) once a tx has landed. Same wallet + token with a live quote gets the same tx back (one reference, can land once). **Residual (Low):** two quotes both approved within a few seconds, before either lands, can both settle. There are no refunds in this demo; the receipt shows the paid signature. Worth a refund path before real use |
| SP-4 | Medium | The server no longer sees the signed tx before it is sent (wallets may also add priority-fee or assertion instructions, or replace the blockhash, as the spec allows for unsigned txs) | Detection does not trust the tx shape: `verifyPayment` reads the confirmed tx and requires `meta.err === null`, merchant USDC delta ≥ the attempt's target (exact for direct USDC), the reference key, and the memo. Only then is the payment confirmed. The shopper's own wallet is what protects the shopper from changes to their own tx |
| SP-5 | Low | Junk txs that include a public reference key (after the real one lands) | All signatures for the reference are checked oldest first and one that verifies wins; a replaced quote's failed tx is ignored. A junk tx can at worst make the live quote show "failed" before the real one is found (self-heals on the next poll) |
| SP-6 | Low | Quote expiry can't be enforced at submit time any more | The 30 s quote is enforced when the wallet asks for the tx (re-scan rebuilds an expired quote). Price protection inside the tx is Jupiter's min-out plus the exact USDC transfer, so a late landing still pays the merchant the target or reverts |
| SP-7 | Low | RPC load from polling | Reference lookups run only after a scan, for at most the 5 newest unsigned/replaced quotes from the last 10 minutes, 10 signatures each |
| SP-8 | Info | Error detail returned to wallets | The `message` is plain copy; `error.code` is an internal code (for example `TOKEN_NOT_IN_WALLET`), never a key, URL or stack |

**Needs you:** a real scan on mainnet with Phantom and with Solflare (versioned-tx support, the message line, the icon, and whether the wallet modifies the tx); `pnpm dryrun:scan` against the deploy; confirm the deploy's `APP_ORIGIN` is the https URL (the icon URL is built from it).

Tests added: 34 integration tests on the scan flow (GET/POST valid, bad account, bad body, unknown/expired payment, malformed token, thin/unpriced token, not enough balance, token not held, simulation failure, rate limit + CORS, re-scan idempotency, quote replacement, double-pay refusal; detection: no lookups before a scan, not found yet, verified, processed-only, amount/memo/recipient mismatch, failed tx, replaced quote credited, junk tx loses, landed-before-expiry) and unit tests for the checkout view state and the Solana Pay helpers (100% coverage gate).

## Automated checks

| Check | Command | Result |
|---|---|---|
| Secrets in tracked files | `pnpm run secrets` | clean (159 files, stage 5) |
| Secrets in full git history | `git log -p --all \| check-secrets.sh --stdin` (9 commits) | 3 hits, all false positives (see S-1) |
| Secrets in built bundle | `pnpm build && bash scripts/check-bundle-secrets.sh` | clean. Built with canary key/RPC/token values and none appear in `.next/static` or prerendered HTML. Negative control (planted canary) is caught |
| Dependencies | `pnpm audit --prod` | 0 critical, 0 high, 4 moderate (see D-1) |
| Unit + integration tests | `pnpm vitest run` | 208 passing after stage 5 (189 at stage 3) |
| Lint / typecheck / build | `pnpm lint`, `pnpm typecheck`, `pnpm build` | 0 errors (1 unused-import warning) |
| `NEXT_PUBLIC_E2E=1` production build | `NEXT_PUBLIC_E2E=1 pnpm build` | fails as intended |

## Findings

### Fixed in this pass

| ID | Sev | Where | Finding → fix |
|---|---|---|---|
| T-1 | **High** | `src/lib/solana/inspectTx.ts` | `inspectTx` allowed the System program with no rules and let any top-level `TransferChecked` to a non-merchant account pass (`continue`). A hostile or compromised Jupiter response, or a tampered tx, could have drained the shopper's SOL or tokens in the same transaction. The file itself carried a TODO for it. **Fix:** System program now allows only `TransferSol` from the shopper to the shopper's own wSOL account (Jupiter's wrap step); everything else fails closed. Top-level `Transfer`, `Burn`, `BurnChecked` are forbidden; top-level `TransferChecked` must be classic-Token to the merchant USDC account (Jupiter moves tokens by CPI, never top-level). ATA-create is allowed only for the shopper's accounts or the merchant USDC account. 8 new negative/positive tests |
| T-2 | Medium | `inspectTx.ts`, `tests/fixtures/jupiter/build-sol-usdc.json` | Compute-unit price cap (`MAX_CU_PRICE_MICROLAMPORTS = 2,000,000`) was defined but never enforced. **Fix:** enforced in `inspectTx` (`CU_PRICE_TOO_HIGH`). The Jupiter fixture carried a truncated 100M µL/CU instruction that the new rule exposed; replaced with 1M. **Needs you:** run `pnpm dryrun` against live Jupiter once. If Jupiter ever returns a priority fee above the cap, checkout fails closed with `UNSAFE_TX`; raise the cap or pass a lower priority-fee setting if so |
| W-1 | Medium | `src/lib/security/headers.ts`, attempts + submit routes | No Origin check on public POSTs (a cross-site `text/plain` form post is accepted by `request.json()`). **Fix:** `hasForeignOrigin()` rejects a POST whose `Origin` host is not the request Host or `APP_ORIGIN` (403 `FOREIGN_ORIGIN`). Requests with no Origin (curl, tests) still pass. Admin create already needs a Bearer header |
| W-2 | Medium | status, `payments/[id]`, `currencies`, `qr` routes | These had no per-IP rate limit (status hits the RPC; currencies hits CoinGecko). **Fix:** added limits (120, 60, 30, 60 per minute). QR also capped at 300 chars |
| W-3 | Low | `public/merchant.html` | Dead legacy page, admin token in a plaintext input, inline script. **Fix:** deleted; `/merchant/new` replaces it (password field) |
| C-1 | Low | `src/config/env.ts` | Default merchant name was "Hanga Frames" (a different business). **Fix:** default is now "AnyPay Demo Shop" |
| S-2 | Low | `scripts/check-bundle-secrets.sh` | The script the checklist calls for did not exist. **Fix:** added; supports canary values; an env var *name* in a placeholder is not flagged |

### Open, with justification

| ID | Sev | Where | Finding / justification |
|---|---|---|---|
| D-1 | Medium (not reachable) | `uuid <11.1.1`, `stream-json <3.6.0` via `@solana/web3.js@1.99.0 → jayson@4.3.0` | 4 moderate advisories (GHSA-w5hq-g745-h8pq, -528h-pc64-c93x, -hqr4-qq8f-hg3x, -mjw6-4jj6-33hc). All sit under the pinned `web3.js@1.99.0` (required version; wallet adapters depend on it). The server never uses web3.js; the browser uses only `VersionedTransaction`, and jayson's node-only JSON-RPC client is not on that path. No high or critical. A pnpm override was not applied because it risks breaking wallet adapters before the demo |
| S-1 | Info | history scan | 3 false positives: two pattern definitions inside `check-secrets.sh` (the stdin scan can't apply its own filename exclusion) and the placeholder `COINGECKO_API_KEY=<your-key-here>` in `docs/human-steps.md`. No key, token or keypair ever committed. `.merchant-keypair.json` appears in history only as a `.gitignore` line and as a path read by `scripts/create-ata.js` |
| S-3 | Low | `scripts/create-ata.js` | Devnet helper reads a git-ignored `.merchant-keypair.json` (`fromSecretKey`). Checklist expects no such code outside localnet tests. Not imported by the app; consider deleting before making the repo public if you don't use it |
| W-4 | Low (improved in stage 5) | `next.config.ts` | Wallet adapters are gone, so production CSP no longer has `'unsafe-eval'` (dev keeps it for Next) and `connect-src` is `'self'` only. `'unsafe-inline'` remains for Next's inline scripts. Everything else is tight: `frame-ancestors 'none'`, img allowlist, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy. **Needs you:** confirm headers on the deployed URL with `curl -I` |
| W-5 | Low | `src/lib/security/rateLimit.ts` | Limiter is in-process; on Vercel each lambda has its own counters, so it's best-effort. Keyed on `x-forwarded-for`, which Vercel sets. Fine for a hackathon; use Upstash limiter for production |
| P-1 | Low | `src/lib/solana/verify.ts` | Swap path accepts merchant delta ≥ target (direct-USDC is exact). Safe: the signed tx contains one transfer of exactly the target, and `inspectTx` forbids a second. Tighten later if wanted |
| P-2 | Low | receipt page | Checklist asks for a re-verify on first load if older than 10 min. Not implemented. The receipt only renders "Paid" for a payment that `getPaymentStatus` set to `confirmed` after `verifyPayment().ok`, so this is defensive only |
| P-3 | Fixed | `service.ts` | Unused `MAX_SLIPPAGE_BPS` import removed. Slippage is 50 or 100 bps by construction, so the ≤100 bps cap holds |
| L-1 | Low | logs | Production logs print error objects from the route catch blocks (server-side only) and CoinGecko call metadata (endpoint, status, ms). No keys, RPC URLs or signed txs are logged by our code; client errors are codes only |
| N-1 | Needs you | UX / a11y | 360 px layout, 44 px targets, AA contrast, keyboard-navigable token list: designed for, but not measured with a tool. Newbie, README-run and demo tests need a human and live keys |

## Checklist walk-through

**1. Secrets and keys**
- History, tracked files, bundle: clean (above). `.env*` ignored except `.env.example`; `.env.example` has placeholders only; no real values in tests (fixtures use `test-key`-style values).
- No `NEXT_PUBLIC_*` holds a key: only `NEXT_PUBLIC_SOLANA_CLUSTER` and `NEXT_PUBLIC_E2E`. Key reads: `env.ts` plus `coingecko/client.ts`, `jupiter/client.ts`, `solana/rpc.ts`, `store/redis.ts`, `security/headers.ts` (all server-side; 14 modules import `server-only`). Bundle scan confirms no leak.
- Private keys: only `scripts/create-ata.js` (S-3).
- Screenshots in `docs/screenshots/` are fixture/dev renders with no keys. **Needs you:** the demo video must not show `.env` or dashboards.

**2. Transaction safety**
- `inspectTx` runs on the unsigned tx before it is returned to the wallet. Since stage 5 the wallet signs and submits, so there is no server-side signed-tx check; the on-chain `verifyPayment` is the post-sign control (see "Stage 5" above). Unit tests: 28 cases now (injected Approve/ApproveChecked/SetAuthority, CloseAccount to a stranger, 2 signers, wrong decimals/mint/destination, double transfer, wrong fee payer, System drain/CreateAccount/Assign, high CU price, plain Transfer/Burn, ATA for a stranger).
- Program allowlist pinned and fails closed on unknown programs. Jupiter program ID is pinned (`JUP6Lkb…`); re-confirm against a live response with the dry run.
- Recipient is the merchant USDC ATA derived server-side from `MERCHANT_WALLET`; the amount is `usdcTargetAtomic`, decimals 6, mint USDC; the client sends only mint choice and wallet.
- Fee payer and only signer = shopper (the account the wallet POSTs). No wallet code in the page at all since stage 5.
- Pre-sign simulation asserts the merchant delta. Swap + transfer are one transaction.
- Slippage 50/100 bps, price impact ≤ 1%, CG deviation ≤ 3% (`liquidity.ts`), CU price now capped (T-2).

**3. Payment state integrity**
- The only code that sets `confirmed` is `getPaymentStatus` after `verifyPayment().ok` (service.ts:768; grep shows no other writer).
- Failed, expired, short-by-one, wrong-memo, no-reference cases are covered by integration tests (`payments.flow.test.ts`) and never render paid.
- One in-flight attempt per payment, per-payment locks around transitions, idempotent create (409 on key reuse) and submit. `submitted` is never TTL-expired (service.ts:724 and the state machine).
- Crash recovery via the reference key: logic exists; the localnet test is not written. **Needs you / later.**

**4. Web security**
- Headers: see W-4. No CORS headers are emitted on `/api/*` (Next default). Foreign-Origin POSTs now rejected (W-1).
- No `redirect(` or external `router.push` in `src`; payment links carry only the id (regex-validated).
- Inputs: zod on every body; ids by regex; submit body capped at 2,300 chars; admin token compared with `timingSafeEqual`; rate limits on every route now (W-2).
- Token names render as text, logos only from allowlisted hosts (`TokenLogo.tsx`), no `dangerouslySetInnerHTML`.
- `NEXT_PUBLIC_E2E=1` makes the production build fail. No `DEBUG_*` flags exist.

**5. Dependencies**: see D-1. `@solana/web3.js` pinned at exactly 1.99.0, lockfile committed; only dev-types use `^` ranges.

**6. Hackathon compliance**
- All 9 commits are dated 2026-12-02 or later; the first is "Initial commit from Create Next App". README says "Built from 1 Dec 2026".
- No Builder Kit recipe files in the tree.
- CoinGecko is core: fiat rate, wallet balances, token prices, discovery, liquidity verdict, deviation check (≥ 5 uses), and checkout fails closed when CG is down or stale (tests).
- Solana is meaningful: wallet connect, signed swap-and-pay tx, on-chain verification.
- "Data by CoinGecko API" appears on the landing, checkout and receipt; no endorsement wording. No "Dantown" anywhere in `src`, README or docs.
- **Needs you:** repo is currently **private**; it must be public under AbiodunCreatives before submission. Real-run screenshots/video, and a 3:00 demo.

## Files changed in this stage
`src/lib/solana/inspectTx.ts`, `src/lib/security/headers.ts`, 6 route files, `src/config/env.ts`, `scripts/check-bundle-secrets.sh` (new), `tests/unit/inspectTx.test.ts`, `tests/unit/foreignOrigin.test.ts` (new), `tests/fixtures/jupiter/build-sol-usdc.json`, `public/merchant.html` (deleted), this file.
