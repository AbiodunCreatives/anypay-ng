# AnyPay NG — security & compliance audit (Stage 3)

Date: 2026-12-05 · Branch: `finish-hackathon` · Checklist: `.kiro/skills/pay-any-token-checkout/references/audit-checklist.md`
Severity: Critical (funds/keys at risk, or DQ) · High (wrong payment state, broken core flow) · Medium · Low.

**Result: no Critical or High findings open.** Three issues (one High, two Medium) were found and fixed in this pass.
Items marked **needs you** can only be proven with live keys, a wallet, or the deployed site.

## Automated checks

| Check | Command | Result |
|---|---|---|
| Secrets in tracked files | `pnpm run secrets` | clean (146 files) |
| Secrets in full git history | `git log -p --all \| check-secrets.sh --stdin` (9 commits) | 3 hits, all false positives (see S-1) |
| Secrets in built bundle | `pnpm build && bash scripts/check-bundle-secrets.sh` | clean. Built with canary key/RPC/token values and none appear in `.next/static` or prerendered HTML. Negative control (planted canary) is caught |
| Dependencies | `pnpm audit --prod` | 0 critical, 0 high, 4 moderate (see D-1) |
| Unit + integration tests | `pnpm vitest run` | 189 passing (includes 8 new `inspectTx` tests and 5 new origin-guard tests) |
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
| W-4 | Low | `next.config.ts` | CSP has `script-src 'unsafe-inline' 'unsafe-eval'` (comment says wallet adapters need eval). Everything else is tight: `frame-ancestors 'none'`, img allowlist, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy. **Needs you:** confirm headers on the deployed URL with `curl -I` |
| W-5 | Low | `src/lib/security/rateLimit.ts` | Limiter is in-process; on Vercel each lambda has its own counters, so it's best-effort. Keyed on `x-forwarded-for`, which Vercel sets. Fine for a hackathon; use Upstash limiter for production |
| P-1 | Low | `src/lib/solana/verify.ts` | Swap path accepts merchant delta ≥ target (direct-USDC is exact). Safe: the signed tx contains one transfer of exactly the target, and `inspectTx` forbids a second. Tighten later if wanted |
| P-2 | Low | receipt page | Checklist asks for a re-verify on first load if older than 10 min. Not implemented. The receipt only renders "Paid" for a payment that `getPaymentStatus` set to `confirmed` after `verifyPayment().ok`, so this is defensive only |
| P-3 | Low | `service.ts:11` | `MAX_SLIPPAGE_BPS` imported but unused (lint warning). Slippage is 50 or 100 bps by construction, so the ≤100 bps cap holds |
| L-1 | Low | logs | Production logs print error objects from the route catch blocks (server-side only) and CoinGecko call metadata (endpoint, status, ms). No keys, RPC URLs or signed txs are logged by our code; client errors are codes only |
| N-1 | Needs you | UX / a11y | 360 px layout, 44 px targets, AA contrast, keyboard-navigable token list: designed for, but not measured with a tool. Newbie, README-run and demo tests need a human and live keys |

## Checklist walk-through

**1. Secrets and keys**
- History, tracked files, bundle: clean (above). `.env*` ignored except `.env.example`; `.env.example` has placeholders only; no real values in tests (fixtures use `test-key`-style values).
- No `NEXT_PUBLIC_*` holds a key: only `NEXT_PUBLIC_SOLANA_CLUSTER` and `NEXT_PUBLIC_E2E`. Key reads: `env.ts` plus `coingecko/client.ts`, `jupiter/client.ts`, `solana/rpc.ts`, `store/redis.ts`, `security/headers.ts` (all server-side; 14 modules import `server-only`). Bundle scan confirms no leak.
- Private keys: only `scripts/create-ata.js` (S-3).
- Screenshots in `docs/screenshots/` are fixture/dev renders with no keys. **Needs you:** the demo video must not show `.env` or dashboards.

**2. Transaction safety**
- `inspectTx` runs on the unsigned tx (service.ts:524) and the signed tx (service.ts:673). Unit tests: 28 cases now (injected Approve/ApproveChecked/SetAuthority, CloseAccount to a stranger, 2 signers, wrong decimals/mint/destination, double transfer, wrong fee payer, System drain/CreateAccount/Assign, high CU price, plain Transfer/Burn, ATA for a stranger).
- Program allowlist pinned and fails closed on unknown programs. Jupiter program ID is pinned (`JUP6Lkb…`); re-confirm against a live response with the dry run.
- Recipient is the merchant USDC ATA derived server-side from `MERCHANT_WALLET`; the amount is `usdcTargetAtomic`, decimals 6, mint USDC; the client sends only mint choice and wallet.
- Fee payer and only signer = shopper. No `signMessage` / `signAllTransactions` anywhere (grep).
- Pre-sign simulation asserts the merchant delta; post-sign simulation uses `sigVerify:true`. Swap + transfer are one transaction.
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
