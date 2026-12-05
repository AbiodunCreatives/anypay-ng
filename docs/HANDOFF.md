# Agent Handoff — AnyPay NG

**Updated:** 2026-12-05 · **Branch:** `finish-hackathon` (PR #1 into `main`) · **Repo:** https://github.com/AbiodunCreatives/anypay-ng (private until Abiodun makes it public)
**Deadlines (UTC):** CoinGecko Analyst key claim **12 Dec 23:59** · feature freeze 13 Dec · Superteam Earn submission **15 Dec 23:59**.

## Status: code complete for the demo, waiting on keys, deploy and recording

| Area | State |
|---|---|
| Core flow (create link, token list, review, status, receipt) | Built. Never exercised with real keys or a real signed mainnet payment |
| UI | Redesigned (light consumer-fintech theme, `AppShell`, CSS modules). `copy.ts` verdicts and `errorCopy.ts` wired into checkout |
| Unit + integration tests | 189 passing, no keys or network. 100% coverage on pure modules |
| `inspectTx` | Hardened in the audit (System/Token/ATA/CU-price rules). Run `pnpm dryrun` live to confirm it accepts a real Jupiter response |
| Audit | `docs/audit.md`. No Critical/High open |
| Docs | README, `docs/submission.md` (draft form answers), `docs/demo-script.md` (3-minute script) |
| Not done | Playwright E2E, localnet tests, wallet-connected real screenshots, deploy, demo video, `pnpm preflight` (needs e2e/localnet/dryrun) |

## Things the next agent must know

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
4. Run the manual mainnet smoke test with a shopper wallet and sign a small payment (₦1,500 to ₦15,000).
5. Deploy to Vercel (Upstash Redis store, `NEXT_PUBLIC_E2E=0`), put the URL in the README and `docs/submission.md`. Check response headers with `curl -I`.
6. Take 2 to 4 real screenshots (token list, review, paid receipt, Solscan) into `docs/screenshots/` and update the README table.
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
pnpm test                 # 189 tests, no keys
pnpm typecheck && pnpm lint
pnpm build                # needs the 6 env vars set (dummy values are fine for a build)
pnpm dev                  # needs real keys in .env.local
pnpm dryrun 15000 ngn     # needs keys and DRYRUN_SHOPPER, simulate only
pnpm secrets
```

Use `PAYMENTS_STORE=memory` for tests and scratch runs. Node 20+ works; vitest is pinned to 2.1.9 for that reason.
