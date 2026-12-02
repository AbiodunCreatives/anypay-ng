# Audit checklist (write findings to `docs/audit.md`: ID, severity, file:line, fix/justification)

Severity: Critical (funds or keys at risk, or a DQ) · High (wrong payment state, or a broken core flow) · Medium · Low.

## 1. Secrets and keys (Critical)
- [ ] `git log -p --all | bash .kiro/skills/pay-any-token-checkout/scripts/check-secrets.sh --stdin` is clean (whole history, not just HEAD).
- [ ] `.env.example` has every variable with empty or placeholder values. `.env*` is git-ignored. No real values in tests or fixtures.
- [ ] `pnpm build && bash scripts/check-bundle-secrets.sh`: no key, RPC host or `x-cg-pro` string in `.next/static`.
- [ ] No `NEXT_PUBLIC_*` holds a key or a keyed URL. All key reads live in `server-only` modules.
- [ ] Logs never print keys, full RPC URLs or signed transactions in production. Error messages to the client are codes, not stack traces.
- [ ] Screenshots and the demo video show no `.env`, terminal keys or dashboard keys.
- [ ] No private key anywhere: `grep -R "secretKey\|privateKey\|fromSecretKey\|BS58_PRIVATE" src scripts` hits only localnet test code that generates keys at runtime.

## 2. Transaction safety (Critical/High)
- [ ] `inspectTx` runs on the unsigned **and** signed transaction. The negative tests cover each forbidden pattern.
- [ ] Top-level program allowlist pinned. The Jupiter program ID is pinned from a live response. An unknown program fails closed.
- [ ] Recipient = merchant USDC ATA derived server-side from env. No client input reaches recipient, mint or amount.
- [ ] Amount = `usdcTargetAtomic` exactly (Plan A). Decimals 6. Mint = USDC.
- [ ] Fee payer and only signer = shopper. We never ask for `signMessage`/`signAllTransactions`.
- [ ] Pre-sign simulation asserts the merchant delta. Post-sign simulation uses `sigVerify:true`.
- [ ] The message-hash comparison rejects wallet-modified transactions.
- [ ] Swap + transfer in one transaction. No code path splits them.
- [ ] Slippage ≤ 100 bps. Price impact ≤ 1%. CG deviation ≤ 3%. CU price capped.

## 3. Payment state integrity (High)
- [ ] The only setter of `confirmed` is `onVerified()` after `verifyPayment().ok` (grep proves it).
- [ ] The failed, expired, short-by-one, wrong-memo and no-reference cases never render "Paid" (unit + e2e).
- [ ] One in-flight attempt per payment. Locks around transitions. Idempotent create and submit.
- [ ] A `submitted` payment never expires before its signature is resolved.
- [ ] Reconciliation via the reference key works after a browser crash (localnet test).
- [ ] The receipt page reads from the store **and** re-verifies on first load if it's older than 10 min (cheap and defensive).

## 4. Web security (High/Medium)
- [ ] CSP, nosniff, frame-ancestors none, Referrer-Policy, Permissions-Policy set and verified in the response headers.
- [ ] CORS: no ACAO header on `/api/*`. POSTs reject a foreign `Origin`.
- [ ] Payment links carry only the id. No redirect or return params anywhere (grep `redirect(`, `router.push(` with external URLs).
- [ ] Inputs zod-validated. Address checks via `isAddress`. Ids by regex. Body size limits.
- [ ] Per-IP rate limits on every API route. The admin token is compared in constant time.
- [ ] Token strings rendered as text. Control/RTL characters stripped. Images only from allowlisted hosts. No `dangerouslySetInnerHTML`.
- [ ] `NEXT_PUBLIC_E2E=1` cannot ship: the production build fails if it's set. `DEBUG_*` flags are refused in production.

## 5. Dependencies (Medium)
- [ ] `pnpm audit --prod` has no high or critical findings (or each is justified as not reachable).
- [ ] Exact pins. Lockfile committed. `@solana/web3.js` only `1.99.0` (client). Not 1.95.6/1.95.7.
- [ ] No unexpected install scripts (`pnpm install --ignore-scripts` works. Build scripts are reviewed).

## 6. Hackathon compliance (DQ risks, Critical)
- [ ] The repo was created on or after 1 Dec 2026. Every commit is ≥ 1 Dec. The README states "Built from scratch during Long Tail (from 1 Dec 2026)".
- [ ] Not a Builder Kit recipe reskin: no files copied from the consumer-wallet recipe. Run a diff against the kit source if you cloned it to study.
- [ ] CoinGecko is **core**: remove the CG client in a branch and the product can't price, discover or gate tokens (the CG-is-core test below).
- [ ] Solana is **meaningful**: wallet connect + a signed swap-and-pay transaction + on-chain verification.
- [ ] Attribution "Data by CoinGecko API" next to every CG figure. No partnership/endorsement wording.
- [ ] Public GitHub repo under AbiodunCreatives. Demo ≤ 3:00, viewable by link. README has setup, How CoinGecko API is used,
      How Solana is used, 2–4 screenshots, `.env.example`.
- [ ] No fabricated results: screenshots and video come from real runs. Devnet shots are labelled devnet.
- [ ] One track only (Consumer Apps). Personal entry (@bioduncrypt_). No Dantown branding.
- [ ] The hackathon key isn't shared or published, and isn't used in a public client.

## 7. Judging self-tests
- **Newbie test:** a person new to crypto pays a link with no help. Pass = no questions asked, done in < 2 min. Note every hesitation and fix the copy.
- **CG-is-core test:** list every screen element and server decision that depends on CoinGecko (rate, USDC amount, discovery, prices, the
  liquidity verdict, deviation check). Pass = ≥ 5 distinct uses, and the product fails closed without CG.
- **Solana-is-meaningful test:** pass = a real signed mainnet transaction moves value to the merchant, and the app proves it from chain data.
- **README run test:** a fresh machine and a fresh clone, following only the README, reaches a working checkout in ≤ 15 min (fixture mode
  if no keys, live mode with keys). Fixture mode must be clearly labelled "demo data".
- **Demo test:** the video tells problem, solution, live payment, thin-token stop and proof in ≤ 3:00.

## 8. UX and accessibility (Medium)
- [ ] 360 px layout, 44 px targets, AA contrast, `aria-live` status, keyboard-navigable token list.
- [ ] No jargon from the "Never say" list in `ux-copy.md`.
- [ ] The network banner is always visible. Devnet is clearly marked.
