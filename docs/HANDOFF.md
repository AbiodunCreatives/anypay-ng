# Agent Handoff — AnyPay NG

**Updated:** 2026-12-05 (stage 5: scan to pay) · **Branch:** `finish-hackathon` (PR #1 into `main`) · **Repo:** https://github.com/AbiodunCreatives/anypay-ng (private until Abiodun makes it public)
**Deadlines (UTC):** CoinGecko Analyst key claim **12 Dec 23:59** · feature freeze 13 Dec · Superteam Earn submission **15 Dec 23:59**.

## Status: code complete for the demo, waiting on keys, deploy and recording

| Area | State |
|---|---|
| Core flow (create link, token list, scan to pay, status, receipt) | Built. **No wallet connection**: Solana Pay transaction request (`/api/solana-pay/[paymentId]`), payment found by reference. Never exercised with real keys, a real wallet scan or a real mainnet payment |
| UI | Rebuilt in stage 6 (see below): merchant-led, mobile-first, demo payouts. `copy.ts` verdicts and `errorCopy.ts` wired into checkout |
| Unit + integration tests | 237 passing, no keys or network. 100% coverage on pure modules (incl. `checkout/flow.ts`, `solanaPay/messages.ts`) |
| `inspectTx` | Hardened in the audit (System/Token/ATA/CU-price rules). Run `pnpm dryrun` live to confirm it accepts a real Jupiter response |
| Audit | `docs/audit.md`. No Critical/High open |
| Docs | README, `docs/submission.md` (draft form answers), `docs/demo-script.md` (3-minute script) |
| Not done | Playwright E2E, localnet tests, real-scan screenshots, deploy, demo video, `pnpm preflight` (needs e2e/localnet/dryrun) |

> **UX review and next tickets:** [`docs/ux-review.md`](ux-review.md) (findings) and [`docs/HANDOFF-ux.md`](HANDOFF-ux.md) (tickets UX-01…26, real PAJ wiring plan, definition of done). Do the P0 tickets before recording the demo.

## Stage 6: merchant-led UI + demo payouts (5 Dec)

New design system (light grey canvas, white 24px cards, near-black pill CTAs, lime `#c6f36b` as the single accent, one peach gradient hero card, floating pill nav). Old purple/teal system is gone everywhere. Tokens are in `src/app/globals.css`; buyer pages still use `src/components/ui.module.css` (restyled, same class names); merchant pages use `src/components/merchant/merchant.module.css`.

- **Merchants:** `src/lib/merchants/*` (signup code via a `CodeSender` interface, mock = code `123456`; cookie sessions `anypay_session` in the store KV; merchant record; per-merchant payment index). The store interface gained `getKV/setKV/delKV` (memory, file, redis). Payments now carry optional `merchantId`, `note`, `paidAt`, `payout`.
- **Payouts:** `src/lib/payouts/*`. `PayoutsProvider` mirrors PAJ v2 (`getBanks`, `resolveAccount`, `createOfframpOrder`, `getOrderStatus`, `parseWebhook`). `MockPayouts` is the default (`PAYOUTS_MODE=mock`): `…0000` account = not found, `…9999` = lookup down, payout goes INIT, PROCESSING (1s), COMPLETED (8s) after the payment is first seen confirmed. `PajPayouts` is a stub that throws `PAJ_NOT_WIRED`. UI labels mock mode as Demo.
- **API:** `/api/merchant/{signup,verify,logout,banks,resolve,bank,summary}`, `/api/payments/[id]/payout` (public, bank name + last 4 only). `POST /api/payments` takes a merchant session cookie (needs a saved bank, NGN, optional note) or the old admin bearer token. On-chain path is unchanged: USDC goes to `MERCHANT_WALLET`.
- **Not wired / known gaps:** nothing sends USDC to PAJ; no PAJ webhook route; the account number is stored in plain KV (encrypt or tokenise before real use); sign-in code is a mock; the per-merchant payment index is a read-modify-write list (fine for a demo); `refreshPayout` can race on first read (idempotent in mock mode, must be done at quote time for real PAJ).
- **Screenshots:** `tsx --conditions=react-server scripts/seed-demo.ts` (fake merchant + payments + fake session token), start the app, then `SHOT_BASE=... CHROME_PATH=/usr/bin/google-chrome node scripts/screenshots-merchant.mjs`. Demo-only; never run the seed against a real deployment.

### Wiring real PAJ (next)

1. `PajPayouts`: `x-api-key` header against `https://api.paj.cash/pub/v2`: banks list, account resolve, `POST /offramp {bankCode, accountNumber, currency:"NGN", fiatAmount, mint: USDC, chain:"SOLANA", webhookURL, referenceId, businessUSDCFee?}`.
2. At quote time create the order, then make the swap's destination PAJ's `address` (and allow that address in `inspectTx`/`verifyPayment`) instead of `MERCHANT_WALLET`. Keep a USDC-to-merchant-wallet fallback setting.
3. Add a signed webhook route that calls `parseWebhook` and updates `payment.payout.status` (INIT, PROCESSING, COMPLETED, ERROR). Handle two buyers paying at once (PAJ reuses deposit addresses) or use the permanent per-account address (`POST /bank-account`).
4. KYC stays off for the hackathon; before launch decide with PAJ (BVN/NIN, business-name accounts).

## Things the next agent must know

- **Scan to pay (stage 5).** No wallet adapter anywhere. Flow: `GET /api/payments/[id]/tokens` (catalog in `src/config/tokens.ts` + optional `?mint=`, live verdicts, estimates) → QR/deep link for `solana:<https…/api/solana-pay/[id]?token=<mint>>` → wallet GET (label/icon) and POST `{account}` → `transactionRequest()` → `createAttempt()` (unchanged quote/gate/inspect/simulate) → wallet submits → `getPaymentStatus()` runs `detectByReference()` → existing verify → confirmed. The old browser `attempts` and `submit` routes, `checkSignedTx` and server-side `send` are deleted. State machine: `REFERENCE_FOUND` replaces `SIGNED_SUBMIT`; `QUOTE_REPLACED` replaces `USER_REJECTED`/`WALLET_DISCONNECTED`. Threat notes: `docs/audit.md` "Stage 5".
- **`pnpm dryrun` was broken before stage 5** (`dotenv` never installed; `server-only` throws outside Next). Fixed: `scripts/load-env.ts` + `tsx --conditions=react-server`.

- **`PAYMENTS_MODE=fixture` is not implemented.** It is in the env schema only, so the app cannot run without real keys. The README says so. Do not claim a keyless demo.
- **`getTokenInfo` (CoinGecko token info / honeypot flag) is not called by the payment flow.** Don't claim honeypot detection in any copy.
- **SORACAT graduated** and now prices as `NO_PRICE`. For the thin-token demo shot, use a token that is currently thin and priced on CoinGecko (see `docs/demo-script.md`).
- Five live-flow bugs were found by the integration tests and fixed (details in `docs/decisions.md`).
- The Jupiter test fixture (`tests/fixtures/jupiter/build-sol-usdc.json`) is synthetic. Re-record with `scripts/record-fixtures.ts` once keys exist (`DRYRUN_SHOPPER=<pubkey>`).
- Open audit items worth doing if time allows: re-verify on receipt load, Upstash rate limiter, a pnpm override for the 4 moderate `uuid`/`stream-json` advisories (not reachable), delete `scripts/create-ata.js` before going public.

## Owner-only steps (Abiodun)

See `docs/human-steps.md` for env detail. In order:

1. Claim the CoinGecko Analyst key (before 12 Dec 23:59 UTC). Get a Jupiter key and a keyed mainnet RPC URL.
2. Create the merchant wallet, send it 0.01 USDC once, fill `.env.local`.
3. `DRYRUN_SHOPPER=<pubkey> pnpm dryrun 15000 ngn`. Fix anything it reports (watch for `UNSAFE_TX` / `CU_PRICE_TOO_HIGH`).
4. Deploy to Vercel (Upstash Redis store, `NEXT_PUBLIC_E2E=0`, `APP_ORIGIN=<https deploy URL>`), put the URL in the README and `docs/submission.md`. Check response headers with `curl -I`. Real scans need https, so deploy before the smoke test.
5. Create a ₦1,500 link, then `DRYRUN_SHOPPER=<pubkey> pnpm dryrun:scan <deploy URL> <paymentId>`; then open the link on a laptop, pick USDC (then SOL on a second link), scan with the shopper wallet app on your phone, approve, and watch the page go Confirming → Paid → receipt. Repeat once on the phone with "Open in wallet".
6. Take 2 to 4 real screenshots (token list, QR, wallet approval, paid receipt) into `docs/screenshots/` and update the README table (current ones are labelled demo renders).
7. Record the demo (`docs/demo-script.md`), upload it, put the link in the README and `docs/submission.md`.
8. Make the repo public, merge PR #1, and submit on Superteam Earn before 15 Dec 23:59 UTC.

## Known issues and decisions

See `docs/decisions.md` for the full log. Key ones:

1. **`check-secrets.sh` bash 3.2 compat** — `mapfile` replaced with POSIX `while read` loop. macOS bash is 3.2.57.
2. **vitest 2.1.9** — downgraded from 5.x. Node 20 doesn't have `Map.groupBy`. Node 22 is recommended by SKILL.md but machine runs Node 20.
3. **`tsconfig.server.json`** — Next.js 16's plugin overrides `target` in `tsc --noEmit`. Separate tsconfig strips the plugin for the `typecheck` script.
4. **`cacheComponents: true`** removed — incompatible with `export const runtime = "nodejs"` in route handlers.
5. **`generateKeyPair()` for reference address** — using `@solana/kit`'s `generateKeyPair()` to get a fresh random keypair per attempt. Only the public key is stored (the reference). No private key is kept anywhere.

---

## Running the project

```bash
pnpm install
pnpm test                 # 237 tests, no keys
pnpm typecheck && pnpm lint
pnpm build                # needs the 6 env vars set (dummy values are fine for a build)
pnpm dev                  # needs real keys in .env.local
pnpm dryrun 15000 ngn     # needs keys and DRYRUN_SHOPPER, simulate only
pnpm dryrun:scan <url> <paymentId> [mint]   # wallet side of the transaction request, simulate only
pnpm secrets
```

Use `PAYMENTS_STORE=memory` for tests and scratch runs. Node 20+ works; vitest is pinned to 2.1.9 for that reason.
