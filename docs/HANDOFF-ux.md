# AnyPay UX implementation handoff (for the next engineering agent)

**Author role:** lead engineer, payments/consumer fintech. **Date:** 5 Dec 2026.
**Source of truth for the "why":** [`docs/ux-review.md`](ux-review.md) (issue IDs like `CHK-01` are referenced below). **Product/engineering state:** [`docs/HANDOFF.md`](HANDOFF.md).
**Do not implement from memory.** Read the ticket, read the files it names, make the change, add the tests, regenerate the screenshot, commit.

## Implementation status (updated 5 Dec 2026)

| Ticket | Status | Notes |
|---|---|---|
| UX-01 | done | `createPaymentRequest` helper; `busy` resets on every error, 401 goes to sign-in, stable idempotency key, "Add your bank" link, over-limit hint |
| UX-02 | done | Demo badge on landing, buyer checkout, buyer confirmed and receipt; "(demo)" on the naira step; mainnet pill hidden |
| UX-03 | done | "You pay about X USDC" + "The shop receives ₦X"; "What is USDC?"; "Live rate" |
| UX-04 | done | "Payment confirmed. You can hand over the goods now."; naira in transit and needs-attention on the dashboard; failed-payout banner |
| UX-05 | partly | placeholder and `--text3` contrast (tested), 44px targets, `aria-pressed` filters, skip link, route titles, `aria-invalid`/`describedby` on the contact field. Not done: axe script, BankPicker focus trap/inert, debounced amount live region, per-field focus, nav labels |
| UX-06 | partly | `/merchant/signin` + `startSignin` (tested), masked contact, auto-submit on 6th digit, sign-in links, `text` input mode. Not done: resend countdown, back control on code step |
| UX-07 | done | symbol-aware "Paid with", 12-hour WAT `formatFull`, grouped reference, bank name only, calm payout wording (copy button not done) |
| UX-08 | partly | `usePoll` (back-off, hidden-tab pause, wake on online), `OnlineBanner`, 10 s bank lookup timeout; used on merchant summary and payment detail. Buyer checkout polling deliberately untouched. Not done: "Updated x ago" text, retry buttons on every error |
| UX-09..UX-19 | not started | |
| UX-17 | not started | needs Abiodun's Sign-off A |
| P2 | not started | |

## 1. Context

| | |
|---|---|
| Repo | `/workspace/anypay-ng` · https://github.com/AbiodunCreatives/anypay-ng (private) |
| Branch / PR | `finish-hackathon` · PR #1 https://github.com/AbiodunCreatives/anypay-ng/pull/1 (into `main`, **do not merge**) |
| Stack | Next.js 16 (App Router), React 19, TypeScript, CSS modules, zod, vitest 2.1.9 (+ msw), Solana kit, Upstash Redis / file / memory store, Node 20 |
| Product | Merchant-led. Shops price in naira, buyers scan a Solana Pay QR and pay with any liquid Solana token (no wallet connect), the shop gets naira in its bank through PAJ Cash. **PAJ is mocked today** (`PAYOUTS_MODE=mock`). KYC off for the hackathon. |
| Deadlines | Demo recording: as soon as P0 is done. Superteam Earn submission: **15 Dec 23:59 UTC = 16 Dec 00:59 WAT**. CoinGecko key claim: 12 Dec 23:59 UTC. |
| UI code map | Landing `src/app/page.tsx` (+ `page.module.css`) · merchant pages `src/app/merchant/**` · merchant components `src/components/merchant/**` (`merchant.module.css`) · buyer `src/app/pay/[paymentId]/{page,CheckoutClient}.tsx`, `receipt/{page,ReceiptActions}.tsx` · buyer styles `src/components/ui.module.css` · tokens `src/app/globals.css` · pure helpers `src/lib/ui/{keypad,format}.ts`, `src/lib/payouts/{status,accountInput,banks,mock}.ts`, `src/lib/merchants/{contact,summary,service}.ts` |
| Reviewed build | commit `d0c00b7` |

### 1.1 Run it

```bash
cd /workspace/anypay-ng
# dummy, non-secret env (recreate if /tmp was wiped: see "Dummy env" below)
set -a; source /tmp/anypay-dummy.env; set +a
export PAYMENTS_STORE=file PAYOUTS_MODE=mock APP_ORIGIN=http://localhost:3187
npx next build && npx next start -p 3187      # pick your own free port; 3123/3124 may be taken by other agents
# seed a fake merchant + payments + fake session (DEMO ONLY, writes .data/, which is gitignored)
npx tsx --conditions=react-server scripts/seed-demo.ts
```

`pnpm` may fail with a corepack cache error on the box: use `COREPACK_HOME=/tmp/corepack pnpm …` or call `npx` directly as above.

**Dummy env** (`/tmp/anypay-dummy.env`, all fake): `COINGECKO_API_KEY` (any dummy string), `JUPITER_API_KEY` (any dummy string), `SOLANA_RPC_URL=https://api.devnet.solana.com`, `SOLANA_CLUSTER=devnet`, `NEXT_PUBLIC_SOLANA_CLUSTER=devnet`, `MERCHANT_WALLET=11111111111111111111111111111112`, `MERCHANT_NAME="Mama Put Lagos"`, `MERCHANT_ADMIN_TOKEN` (any dummy string), `APP_ORIGIN=http://localhost:3123`, `PAYMENTS_STORE=file`, `PAYMENTS_MODE=fixture`, `NEXT_TELEMETRY_DISABLED=1`. Creating a real payment needs real CoinGecko/RPC; with dummy keys use the seeded payments (`demoOpenPayment0000001`, `demoPaidPayment0000001`) and the demo session cookie.

### 1.2 Commands (run before every commit)

| What | Command |
|---|---|
| Tests (237 at `d0c00b7`) | `npx vitest run` |
| Typecheck | `npx tsc --noEmit -p tsconfig.server.json` |
| Lint | `npx eslint src` |
| Build | `npx next build` (needs the dummy env) |
| Secrets | `bash .kiro/skills/pay-any-token-checkout/scripts/check-secrets.sh` (`pnpm secrets`) |
| Screenshots | start the app, then `SHOT_BASE=http://localhost:3187 CHROME_PATH=/usr/bin/google-chrome SHOT_OUT=docs/screenshots node scripts/screenshots-merchant.mjs` (Playwright's own Chromium may not be installed; system Chrome is at `/usr/bin/google-chrome`) |

The screenshot script also drives the real onboarding flow through the mock auth/PAJ APIs, so it doubles as a smoke test. The image viewer may cache by path: copy a screenshot to a new name before re-reading it.

## 2. Constraints (non-negotiable)

1. **Never force-push. Never push to `main`. Never merge PR #1. Never deploy.** Push to `finish-hackathon` only, with normal fast-forward pushes. Nothing goes live until Abiodun okays it.
2. **Never present mock as real.** Every place that shows a payout, a bank, or "naira sent" must say Demo while `PAYOUTS_MODE=mock`. Do not invent numbers, metrics, testimonials or payout times.
3. **Keep scan-to-pay and the safety checks intact:** `transactionRequest`, `createAttempt`, `inspectTx`, `verifyPayment`, the liquidity rules and verdict copy, the state machine. UX tickets change presentation and copy, not the transaction path. Any ticket that needs server changes says so explicitly (UX-11 cancel, UX-17 double payment, UX-12 re-verify).
4. No wallet connect, anywhere, ever.
5. Secrets: no keys in code, docs or screenshots; `pnpm secrets` must stay clean. The demo session token in `scripts/seed-demo.ts` is fake and local-only.
6. Keep tests green; add the tests each ticket names. No sprawling refactors outside the ticket (UX-16 is the one planned exception, and it is P1).
7. Plain English copy, no Pidgin, no unexplained Solana jargon on the main path. Naira: `₦` prefix, thousands separators, kobo only when non-zero. Times in WAT, one 12-hour format.
8. Accessibility: WCAG 2.2 AA is the bar; targets at least 44×44 CSS px; every colour-only signal also has text.
9. Dantown is irrelevant to this work: do not reference it in code, copy or docs.
10. Commit small and logical, one ticket per commit where practical, message `ux(UX-NN): …`.

## 3. Tickets

Size: **S** under about 1 hour, **M** about half a day, **L** a day or more. Order within a phase is the recommended order. "Screenshot" = what to regenerate in `docs/screenshots/` (labelled demo renders).

### Phase P0: before the demo recording

#### UX-01 · Fix the stuck "Creating…" button (S) · NEW-01
- **Goal:** a failed create never traps the merchant.
- **Files:** `src/app/merchant/new/page.tsx`; new `src/lib/ui/createPayment.ts`.
- **Changes:** move the `fetch` into `createPaymentRequest(amount, note, fetchImpl)` returning `{ok:true,id}` or `{ok:false,code}`. In the page, `try { … } finally { setBusy(false) }` on every path except the successful `router.push` (keep busy until navigation). Keep amount and note on error. For `BANK_REQUIRED`, show the message plus a link to `/merchant/onboarding/bank`. For 401, redirect to `/merchant/signup`. Disable double taps (one idempotency key per attempt, reused on retry of the same amount so a retry cannot create two payments).
- **Acceptance:** after a 500, 409 `BANK_REQUIRED`, 429 and a network error the button returns to "Create payment" and works; amount/note preserved; no duplicate payment created when the user taps twice quickly.
- **Tests:** unit tests for `createPaymentRequest` with a fake fetch (ok, 401, 409, 429, throw, reuse of idempotency key).
- **Screenshot:** `demo-new-payment-error.png` (inject a mocked 429).

#### UX-02 · Demo honesty on the buyer side, landing and merchant waiting state (S/M) · CHK-01, CHK-09, LND-01, LND-04, RDY-04, STT-03, TRUST-03
- **Goal:** nobody can read "naira lands in the bank" in a mock build and believe it is live.
- **Files:** `src/lib/payments/types.ts` (add `payoutsDemo?: boolean` to `PublicPayment`), `src/lib/payments/service.ts` (`toPublicPayment` gets the flag from a third argument), `src/app/pay/[paymentId]/page.tsx` (pass `isDemoPayouts()`), `CheckoutClient.tsx`, `receipt/page.tsx`, `src/app/page.tsx`, `src/app/merchant/payments/[id]/PaymentDetail.tsx`, `src/app/merchant/settings/page.tsx`, `src/components/NetworkBanner.tsx`.
- **Changes:** (a) `DemoBadge` (reuse from `MerchantFrame`) at the top of the checkout card and the receipt whenever `payment.settlesToBank && payment.payoutsDemo`; text "Demo: the shop's naira payout is simulated". (b) In the confirming timeline, hide "Naira sent to the merchant's bank" unless real, or label "(demo)". (c) Landing: a visible Demo chip under the hero CTA when `isDemoPayouts()` (server component) and put "Example data" inside the phone mock. (d) Merchant waiting state shows the Demo badge, not only the paid state. (e) On `SOLANA_CLUSTER=mainnet` hide the amber "Real money" pill for buyers (show nothing or a calm "Secure payment"); keep the devnet pill. (f) Hide the "Sign-in: Demo code" settings row outside demo.
- **Acceptance:** with `PAYOUTS_MODE=mock`, every screen that mentions bank/naira payout shows Demo before and after payment; with `PAYOUTS_MODE=paj` none do. The single-merchant (admin token) flow, which has no bank, shows no naira-to-bank step.
- **Tests:** unit test for `toPublicPayment` flag; render-level checks are covered by the screenshots; add a vitest for the helper that decides whether to show the payout step (`shouldShowPayoutStep({settlesToBank, demo})`) in `src/lib/payouts/status.ts`.
- **Screenshot:** regenerate `demo-landing-*`, `demo-buyer-checkout-*`, `demo-buyer-confirming`, `demo-buyer-receipt`, `demo-payment-ready`.

#### UX-03 · Buyer-first checkout copy (S) · CHK-02, TRUST-04, DET-02
- **Goal:** the buyer sees what they pay and what the shop gets in words they know.
- **Files:** `CheckoutClient.tsx`, `src/lib/liquidity/copy.ts` only if verdict copy changes (it should not), `src/app/pay/[paymentId]/receipt/page.tsx`.
- **Changes:** hero: shop name, `₦15,000` big, sub-line "You pay about 10.37 USDC" with a "What is USDC?" disclosure ("A digital dollar. We swap your token to it for you."). Replace "Merchant gets … USDC" with "The shop receives ₦15,000" (real mode) or "The shop receives 10.37 USDC" (admin/no-bank flow, where that is true). Rate line gets "Live rate" and the update time (use `payment.rate.fetchedAt`, formatted in WAT). Keep the CoinGecko attribution link.
- **Acceptance:** no screen shows "Merchant gets"; USDC is explained once on the checkout; amounts still match `usdcTargetAtomic` exactly.
- **Tests:** extract `describePayment(payment)` (pure) into `src/lib/checkout/copy.ts` and unit test the four combinations (bank/no bank × demo/real).
- **Screenshot:** `demo-buyer-checkout-scan`, `demo-buyer-checkout-desktop`.

#### UX-04 · Merchant "safe to hand over" and honest payout state (M) · DET-01, DET-02, DET-03, DSH-01, DSH-05
- **Goal:** the merchant knows when to release the goods and what the naira status is.
- **Files:** `PaymentDetail.tsx`, `src/app/merchant/page.tsx`, `src/lib/payouts/status.ts`, `src/lib/merchants/summary.ts`, `merchant.module.css`.
- **Changes:** on `paid`/`naira_sent`, title "Payment confirmed" with a lime banner "You can hand over the goods now." and a small "Verified on Solana" proof link; payout status is the secondary line. Timeline step labels: "Naira on its way to your bank" while active. `failed` payout: panel "Your customer's payment is confirmed. Your payout needs attention. Reference: X." with copy button and no retry promise unless retry exists. Dashboard: "Received today" stays (confirmed payments); add "On its way to your bank: ₦X" for confirmed-not-completed and a "Needs attention" count when any payout failed. Extend `summarize()` to return `inTransit` and `needsAttention`.
- **Acceptance:** goods banner shows only when `status==="confirmed"`; in-transit sums confirmed payments with payout status not COMPLETED/ERROR; failed payouts never counted as sent.
- **Tests:** extend `tests/unit/dashboardStatus.test.ts` for `inTransit`, `needsAttention`, WAT day boundaries.
- **Screenshot:** `demo-payment-paid`, `demo-dashboard-mobile`, plus `demo-payment-failed-payout.png` (seeded `demoFailedPayout000001`).

#### UX-05 · Accessibility quick wins (M) · SUP-05, SUP-07, BNK-04, PAY-02, DSH-03, NEW-05, OK-01, LND-05/06, A11Y-01…06, PERF-01
- **Goal:** pass a WCAG 2.2 AA smoke check on every screen.
- **Files:** `merchant.module.css`, `globals.css`, `ui.module.css`, `MerchantFrame.tsx`, `BankPicker.tsx`, `PaymentList.tsx`, `Keypad.tsx`/`new/page.tsx`, `src/app/layout.tsx`.
- **Changes:** darken placeholders to at least 4.5:1 (`#6b7079` on `#f6f7f8`), step numbers and zero-state amount to `--text3`/`--text2` where they carry meaning; segmented buttons 44px; `textBtn`/links min-height 44px; nav shows a label under each icon (11-12px is too small: use 12px bold, or labels only on the active tab and `title`); `BankPicker`: trap focus, restore it to the trigger, set the page `inert` while open; filters become `aria-pressed` buttons (drop `role="tab"` unless adding arrow keys); amount live region announces a debounced final value only; per-field errors with `aria-invalid` + `aria-describedby` and focus the first invalid field; skip link and per-route `<title>` via `metadata`; keypad key height 56px under `@media (max-height: 700px)`; long business names truncate; `scroll-margin-top` for the landing anchor. Pill labels and hints that carry meaning go to at least 13px bold or 14px regular.
- **Acceptance:** run axe (Playwright + `@axe-core/playwright`, dev dependency, local only) against the 10 key pages with zero serious/critical violations; manual keyboard walk-through of onboarding and new payment works; contrast checked with numbers recorded in the PR description.
- **Tests:** add `tests/unit/contrast.test.ts` asserting token pairs meet the ratio (pure maths on the token hex values in `globals.css`), and an axe script `scripts/a11y.mjs` (not part of `vitest`).
- **Screenshot:** all merchant screens at 360×640 (`demo-*-360.png`).

#### UX-06 · Sign-up and a real sign-in path (M) · LND-02, SUP-01…04, SUP-06
- **Goal:** new and returning merchants each have a short path; phone numbers type easily.
- **Files:** `src/app/merchant/signup/page.tsx`, new `src/app/merchant/signin/page.tsx`, `src/lib/merchants/service.ts` (`startSignin`), new `src/app/api/merchant/signin/route.ts` (or extend `signup` with `mode`), `src/app/page.tsx` ("Sign in" link), `src/lib/payments/errorCopy.ts`.
- **Changes:** `inputMode="text"` + `autoComplete="username"` for contact (or switch to `tel` when the first character is a digit); sign-in asks only for contact and code and returns `NOT_FOUND` guidance ("No account with that email or number. Create one."); resend code after a 30 second countdown; mask the destination; auto-submit on the sixth digit; explicit back control on the code step; ask business name only on sign-up. Rate-limit and attempt-limit rules unchanged.
- **Acceptance:** a returning merchant signs in without a business name and lands on the dashboard; resend works (new code replaces old); wrong-code attempts still lock after 5.
- **Tests:** extend `tests/integration/merchant.onboarding.test.ts` for `startSignin` (existing, unknown, resend replaces code, lockout).
- **Screenshot:** `demo-signin.png`, `demo-onboarding-1-signup.png`, `demo-onboarding-2-code.png`.

#### UX-07 · Receipt and formatting fixes (S) · BRC-01…05, DSH-06, DET-04…06
- **Goal:** correct token label, one time format, readable reference.
- **Files:** `src/app/pay/[paymentId]/receipt/page.tsx`, `src/lib/ui/format.ts`, `PaymentDetail.tsx`.
- **Changes:** "Paid with" uses `sanitizeTokenString(attempt.inputSymbol ?? "tokens")` (never the literal "tokens" for known symbols); `formatFull` becomes 12-hour with AM/PM and "WAT", matching `formatWhen`; reference shown as upper-case groups of four (`DEMO PAID PA…`) with a copy button; "Download or print receipt" label; buyer receipt shows bank **name only** (no last four); payout error wording "The shop's payout is being sorted out. You don't need to do anything." (buyer) / support reference (merchant).
- **Acceptance:** BONK, USDC and SOL receipts show their symbols; all absolute times read like "5 Dec 2026, 9:24 PM WAT"; no 24-hour times in the UI.
- **Tests:** `tests/unit/format.test.ts` (`formatFull`, `formatWhen` for today/yesterday/older across the WAT midnight boundary, `formatNaira` with and without kobo, `formatReference`).
- **Screenshot:** `demo-buyer-receipt`, `demo-payment-paid`.

#### UX-08 · Resilience on flaky networks (M) · ESL-02…04, DSH-02, DSH-07, BNK-05, RDY-05, CHK-11
- **Goal:** the UI degrades visibly and recovers by itself.
- **Files:** new `src/components/OnlineBanner.tsx` (+ `useOnline`), `useSummary.ts`, `PaymentDetail.tsx`, `CheckoutClient.tsx` (polling effects), `BankForm.tsx`, new `src/lib/ui/poll.ts`.
- **Changes:** one `usePoll(fn, {baseMs, maxMs})` helper: pauses on `document.hidden`, exponential back-off on errors (cap 30s), resets on success, runs immediately on `online`/`visibilitychange`. Use it in summary, merchant detail and buyer checkout (keep existing intervals as `baseMs`). An "You're offline. We'll update when you're back." banner and "Updated 2 min ago" text. Every error block gets a "Try again" button. Bank lookup gets a 10 second timeout (AbortController) → unavailable state with "Try again". **Do not change** what the polls call or the checkout state machine.
- **Acceptance:** with the network disabled in devtools the banner shows, polling stops hammering, and on reconnect the data refreshes within one interval; hidden tabs make no requests.
- **Tests:** unit-test `poll.ts` back-off maths (pure function `nextDelay(attempt, base, max)`), and `useOnline` logic via a small pure reducer.
- **Screenshot:** `demo-dashboard-offline.png`.

### Phase P1: before submission (15 Dec 23:59 UTC / 16 Dec 00:59 WAT)

#### UX-09 · Merchant desktop layout (M) · DSK-01
- Files: `MerchantFrame.tsx`, `merchant.module.css`, dashboard/payments pages. From 1024px: left rail with labelled nav, two-column dashboard (summary left, list right), keep the phone column below 1024px. Acceptance: no floating pill on desktop; keyboard order is rail then content. Tests: none (visual). Screenshot: `demo-dashboard-desktop.png`, `demo-payments-desktop.png`. Size M.

#### UX-10 · Skeletons, branded not-found and error pages (S/M) · ESL-01, ESL-05, DSH-02
- Files: new `src/components/merchant/Skeleton.tsx`, `src/app/not-found.tsx`, `src/app/error.tsx`, `src/app/merchant/error.tsx`, dashboard/payments/bank pages. Skeletons match final layout (no layout shift). Acceptance: no spinner-only screens; 404 and error pages use the system. Tests: none. Screenshot: `demo-loading.png`, `demo-not-found.png`.

#### UX-11 · New payment and payment-ready improvements (M/L) · NEW-02…07, RDY-01…03, IA-03
- Files: `new/page.tsx`, `PaymentDetail.tsx`, `QrCard.tsx`, `src/app/api/payments/[id]/cancel/route.ts` (server), `src/lib/payments/stateMachine.ts` (`cancelled` is a **state-machine change: add to the 100% coverage suite**), `service.ts`.
- Changes: "Add a note" row opening a sheet (keeps the keypad visible); quick-amount chips; reason text beside a disabled CTA; a lightweight quote line ("About 10.37 USDC at ₦1,446.12, locked until 11:42 PM") from a new `GET /api/quote?amount=` that reuses `getFiatRate`; "Show full screen" QR (white background, large amount, `navigator.wakeLock` where supported); link-expiry countdown; "Share on WhatsApp" + `navigator.share`; "Cancel this payment" (only while `created`, merchant-owned, idempotent, rejects once any attempt exists).
- Acceptance: cancelled links show "Cancelled by the shop" on the buyer page and cannot start an attempt; `cancel` after a signature is detected returns 409.
- Tests: state machine `CANCEL` event cases (allowed from `created`, refused elsewhere), route tests for ownership and 409, quote line unit test. Screenshot: `demo-new-payment`, `demo-qr-fullscreen.png`, `demo-payment-ready`. Size L.

#### UX-12 · Re-verify before changing the payout account (M) · BST-01…04
- Files: `src/app/api/merchant/bank/route.ts`, `service.ts` (`startStepUp`, `verifyStepUp`), `BankForm.tsx`, `src/app/merchant/bank/page.tsx`. Changing an existing account requires a fresh sign-in code (step-up token valid 10 minutes, single use); show a note about in-flight payouts and "For your security we only show the last 4 digits"; notify the merchant at their contact when the account changes (mock sender in demo). First-time bank add during onboarding is unchanged.
- Acceptance: `POST /api/merchant/bank` for a merchant who already has a bank returns 403 `STEP_UP_REQUIRED` without a valid token. Tests: integration tests for step-up success, expiry, reuse, wrong merchant. Screenshot: `demo-bank-change-verify.png`. Size M.

#### UX-13 · Bank step and landing facts (M) · BNK-01…03, 06, 07, LND-03, OK-02
- Files: `BankForm.tsx`, `BankPicker.tsx`, `banks.ts`, `src/app/page.tsx`, `onboarding/done/page.tsx`. "Try again" on lookup failure; mismatch prompt under the verified name ("Payouts go only to this name. Not yours? Choose another account."); "Popular" group (use PAJ's list order or a flag once real); neutral initials chips; 3-3-4 visual grouping; landing "Good to know" strip with **only confirmed facts** (₦300,000 per payment limit now; payout time/fees only after PAJ confirms them); success screen says what happens next. Tests: `searchBanks` with popular grouping; `formatAccountGroups`. Screenshot: `demo-onboarding-3/4/5`, `demo-bank-not-found`. Size M.

#### UX-14 · Payments list and navigation (M) · PAY-01, 03, DSH-04, 08, IA-01, IA-02, ESL-06, RDY-06
- Files: `PaymentList.tsx`, `payments/page.tsx`, `MerchantFrame.tsx`, `summary.ts`, `status.ts`. Filters "All / Waiting / Paid / Needs attention" (`matchesFilter` extended; keep `open`/`paid` aliases only if referenced); date group headers (WAT); search by note/reference; "Load more"; nav becomes Home, Payments, New (centre), Account (bank + settings) with `?filter=` deep link from the "2 payments" pill; first-run guided card. Tests: extend `dashboardStatus.test.ts` for the new filter and grouping helper `groupByDay(rows, now)`. Screenshot: `demo-payments`, `demo-dashboard-mobile`. Size M.

#### UX-15 · First-time buyer help and checkout polish (M/L) · CHK-03, 05…08, TRUST-01, TRUST-02
- Files: `CheckoutClient.tsx`, new `src/components/WalletHelp.tsx`, `src/lib/payments/errorCopy.ts`, `src/lib/liquidity/copy.ts` (additive only). Three-line trust strip under the QR; "Don't have a wallet?" sheet (official Phantom/Solflare store links only; no affiliate links); one-sentence swap explainer (verify against `docs/audit.md` before publishing); three named steps; "Price held for 0:24" with a tooltip, "Link expires in" separate; friendly "not enough balance" recovery that returns to the picker. **Do not change** quote/gate/inspect/simulate logic. Tests: copy functions pure-tested; error mapping test for the balance error. Screenshot: add the **approve + quote timer** and **failed** states, which are missing from the current set: `demo-buyer-approve.png`, `demo-buyer-failed.png`. Size L.

#### UX-16 · One design system (L) · SYS-01…06
- Files: new `src/styles/tokens.css` (semantic tokens), `src/components/ui/{Button,Input,Card,Pill,Sheet,Timeline,Lines}.tsx`, migrate buyer pages off `ui.module.css`, delete duplicates and the `--brand` alias. 6-step type scale, 2 elevations, one radius set, shared motion. **Do this after the P0/P1 UX tickets land, in small commits; the visual result must not change except where the review says so.** Acceptance: `ui.module.css` deleted; screenshots diff-checked (no unintended pixel changes; allow tolerance). Tests: token contrast test from UX-05 still passes. Size L.

#### UX-17 · Double-payment guard and "Already paid" (M) · CHK-04 (open audit item; needs Abiodun's Sign-off A)
- Files: `src/lib/payments/service.ts` (`createAttempt`, `transactionRequest`, `detectByReference`), `stateMachine.ts`, `CheckoutClient.tsx`. Once any attempt for a payment is `submitted`/`confirmed` (or any reference found on chain), reject new quotes with `ALREADY_PAID`/`ATTEMPT_IN_FLIGHT`; the second wallet scan gets a Solana Pay error message; the page shows "This payment is already complete" with the receipt link. Race: take the existing per-payment lock for the check-and-create. Residual risk: two wallets can still sign two valid transactions already quoted before the first lands; document the manual refund note for merchants.
- Acceptance: integration test with two concurrent `transactionRequest` calls yields one quote and one clean rejection. Tests: new cases in `tests/integration/payments.flow.test.ts`; state machine tests (keep 100% coverage). Screenshot: `demo-buyer-already-paid.png`. Size M.

#### UX-18 · Settings, support and trust footer (S/M) · LND-07, BRC-03, STT-01, STT-02, ESL-04
- Files: `settings/page.tsx`, `AppShell.tsx`, new `src/app/{terms,privacy,support}/page.tsx` (placeholders clearly marked "draft" until real text exists; do not link to empty pages). Editable business name (`POST /api/merchant/profile`), sign-out confirmation, support link/email (owner supplies), footer links, expired-link "Contact the shop" only when the merchant opted into a public contact. Tests: profile route validation. Screenshot: `demo-settings`. Size M.

#### UX-19 · Low-end Android performance pass (M) · PERF-02…05
- Measure first with Lighthouse (throttled mobile) on landing, dashboard, checkout; record numbers in the PR (no invented targets). Candidates: lazy `import("qrcode")`, flatten shadows/gradients if jank is measured, `font-display`, drop unused CSS. Acceptance: before/after numbers recorded; no regressions in screenshots. Size M.

### Phase P2: post-hackathon

| ID | Ticket | Notes | Size |
|---|---|---|---|
| UX-20 | Dark theme via semantic tokens; one-shot confetti/haptics (OK-03, NEW-07, CHK-10) | after UX-16 | M |
| UX-21 | PWA: installable, offline shell for the merchant app (PERF-04) | service worker must not cache payment state | L |
| UX-22 | Localisation scaffold (English first; copy moved to a dictionary) | review with native speakers; do not machine-translate money copy | L |
| UX-23 | CSV export and daily summary (PAY-04) | WAT day boundaries | M |
| UX-24 | Capture missing states and write a Playwright smoke suite with screenshots | approve/quote timer, failed, expired, offline, already paid | M |
| UX-25 | Privacy-preserving product events (no PII, no amounts) | needs owner sign-off on what is collected | M |
| UX-26 | Usability test with 5 to 8 real shop owners and buyers, then re-prioritise this list | all findings so far are expert review plus assumptions | M |

## 4. Real PAJ wiring (follows the UX work; separate PRs/commits)

State today: `src/lib/payouts/` has the `PayoutsProvider` interface, `MockPayouts` (default) and `PajPayouts` (stub that throws `PAJ_NOT_WIRED`). Merchants store bank code, account number and account name in KV (`merchant:{id}`). USDC still goes on chain to `MERCHANT_WALLET`; `refreshPayout()` **simulates** an order after the payment is confirmed. Real PAJ must invert that: the order exists **before** the buyer pays, and the buyer's swap pays PAJ.

PAJ v2 (as understood from their docs; **re-read https://docs.paj.cash before coding, do not trust this summary for field names**): base `https://api.paj.cash/pub/v2`, header `x-api-key`; banks list; `POST /offramp {bankCode, accountNumber, currency:"NGN", fiatAmount, mint, chain:"SOLANA", webhookURL?, referenceId?, businessUSDCFee?}` returns `{address, amount, accountName, …}`; statuses `INIT → PROCESSING → COMPLETED | ERROR` by signed webhook; `POST /bank-account` returns a permanent deposit address for a bank account. KYC is off for the hackathon.

### 4.1 Swap the mock for the real provider

1. Implement `PajPayouts` in `src/lib/payouts/paj.ts` against the `PayoutsProvider` interface (`getBanks`, `resolveAccount`, `createOfframpOrder`, `getOrderStatus`, `parseWebhook`). Use `fetch` with `x-api-key` from `PAJ_API_KEY`, 8 second timeout, one retry on 5xx/network only for **idempotent reads** (never auto-retry `createOfframpOrder` blindly, see 4.4). Map PAJ errors to the existing `ACCOUNT_*` and a new `PAYOUT_UNAVAILABLE` code with `errorCopy` entries.
2. `PAYOUTS_MODE=paj` selects it in `getPayouts()`. Add `PAJ_API_KEY` and `PAJ_WEBHOOK_SECRET` to `src/config/env.ts` (required only when `paj`), `.env.example`, `docs/human-steps.md`. `pnpm secrets` must stay clean.
3. Remove the lazy create in `refreshPayout()` for `paj` mode: it should only **read** the stored order status. In `mock` mode keep it, labelled Demo.
4. Mock/real switch must stay visible in the UI (UX-02). In `paj` mode the Demo chips disappear automatically.

### 4.2 Where the buyer's USDC goes (decision needed from Abiodun)

| | Per-order `POST /offramp` | Per-merchant `POST /bank-account` |
|---|---|---|
| Deposit address | per order (**PAJ may reuse addresses across orders**, per their docs) | permanent, one per bank account |
| Amount | fixed naira amount per order; the naira is fixed when the deposit lands | any amount, any time |
| Rate/fee | business rate; `businessUSDCFee` is available (AnyPay's revenue lever) | standard PAJ rate; whether `businessUSDCFee` applies is **unclear, ask PAJ** |
| Matching a payment to a payout | needs `referenceId` + webhook; ambiguous if addresses are reused and two buyers pay at once | match by deposit address (merchant) + amount/time; no per-payment id from PAJ |
| Safety checks | allow-list the order's address per payment | allow-list the merchant's permanent address |
| Pros | exact naira per payment, fee revenue, per-payment status | simple, no pre-pay API call, no PAJ call on the buyer's critical path |
| Cons | PAJ API on the critical path; address-reuse ambiguity; many orders | harder reconciliation; fee/rate unclear |

Recommendation (to confirm with PAJ and Abiodun): **per-order for the pitch (fee revenue, exact naira) with a hard guard against concurrent orders to the same address; fall back to per-merchant deposit addresses if PAJ confirms address reuse breaks reconciliation.** Either way the on-chain verification must change from "merchant wallet balance delta" to "PAJ deposit address balance delta".

### 4.3 Money path changes (security-sensitive; keep the safety checks, extend the allow-list)

- `createPayment()`/quote: call `createOfframpOrder` once per payment (under the existing per-payment lock) with `referenceId = payment.id`, store `{orderId, depositAddress, nairaAmount}` on the payment **before** exposing the QR. If PAJ is down, show "Payments are temporarily unavailable" (do not silently fall back to the merchant wallet unless the merchant opted in to a USDC fallback setting).
- `buildPaymentTx`/`inspectTx`/`verifyPayment`: the USDC destination becomes the PAJ deposit address (its USDC ATA) instead of `MERCHANT_WALLET`. `inspectTx` must allow exactly that destination, the memo and reference as today, and reject any other transfer. Add tests that a transaction to any other address is `UNSAFE_TX`. Keep the Jupiter slippage and `minOut` guarantees; the PAJ amount must be covered by `minOut` (add a small rate buffer, since naira is fixed on deposit; make it a named constant, not a magic number).
- A payment is "Paid on Solana" when the deposit is verified. It becomes "Naira sent" only from the signed webhook (`COMPLETED`).

### 4.4 Idempotency (`referenceId` is **not** deduplicated by PAJ)

- Creating an order is a side effect that can happen twice (retry, double click, two server instances). Guard with our own record: KV `paj-order:{paymentId}` set with a **compare-and-set (`SET NX`)** before the PAJ call, holding state `creating|created`; second callers read the stored order instead of calling PAJ. On a timeout after the PAJ call, **do not re-create blindly**: look the order up by `referenceId` if PAJ offers a lookup, otherwise mark the payment for manual review and expose "Payments are temporarily unavailable".
- Webhooks are at-least-once: process by `(orderId, status)` idempotently; status moves only forward (`INIT < PROCESSING < COMPLETED|ERROR`, never backwards, never out of a terminal state).
- Same for our own `POST /api/payments` (already idempotent via `Idempotency-Key`).

### 4.5 Webhook route

- `src/app/api/paj/webhook/route.ts` (`runtime = "nodejs"`): read the **raw body** (`await req.text()`) **before** any JSON parsing; verify the signature with a timing-safe comparison using `PAJ_WEBHOOK_SECRET`, exactly as PAJ documents (header name, algorithm and encoding: **read their docs; do not guess**); reject stale timestamps if PAJ sends one (replay window); respond 200 quickly after persisting; unknown orders → 200 and log (no retries storm); invalid signature → 401, no body detail.
- Update `payment.payout.status` under the per-payment lock; set `updatedAt`; never overwrite a terminal state. Map `ERROR` to the "Needs attention" UX (UX-04), not "Failed".
- Rate-limit by IP is **not** appropriate for webhooks: rely on the signature.
- Tests: fixtures with a valid/invalid/replayed signature, out-of-order statuses, duplicate delivery, unknown order, tampered body (msw/pure unit; no network).

### 4.6 Double-payment guard

Implement UX-17 **before** real PAJ: with real naira, a second payment to the same order is a refund problem, not just a UX one. Also protect against two buyers paying the same payment id (second scan after the first is detected) and against PAJ's address reuse by tying verification to `reference` + amount + time window.

### 4.7 Accounts, KYC and compliance (owner decisions, not engineering)

KYC off for the hackathon. Before any real launch decide with PAJ: BVN/NIN requirements, business-name accounts, limits, refund policy, and what AnyPay is responsible for when paying other businesses. Encrypt or tokenise stored account numbers; add the step-up re-verification (UX-12); add an audit log for bank changes.

### 4.8 Tests and rollout

- msw fixtures for PAJ (banks, resolve, offramp, errors, webhooks). Contract-style tests assert the exact request body/headers we send.
- Try PAJ staging first if the key works there. Do **one small real payment** end to end (owner-run) before anything is public.
- Nothing is deployed or made live without Abiodun's explicit okay (Sign-offs B to D in `docs/HANDOFF.md`).

## 5. Definition of done

A ticket is done when **all** of these hold:

1. Behaviour matches the ticket's acceptance criteria and the linked review issue is resolved (strike it through in `ux-review.md` with the commit SHA, or delete it).
2. Tests named in the ticket are added and `npx vitest run` is green (count goes up, never down).
3. `npx tsc --noEmit -p tsconfig.server.json`, `npx eslint src`, `npx next build` and the secrets check are clean.
4. Screenshots named in the ticket are regenerated in `docs/screenshots/` and labelled demo renders; stale screenshots referenced in the README are updated.
5. Keyboard and screen-reader sanity check on the touched screens; contrast numbers recorded for any colour change.
6. Mock mode is still labelled Demo everywhere it matters; scan-to-pay and safety checks are untouched (diff the files under `src/lib/solana/` and `src/lib/payments/service.ts` and justify any change).
7. Committed on `finish-hackathon` as `ux(UX-NN): …`, pushed with a normal push. No force-push, no merge, no deploy.
8. `docs/HANDOFF.md` "Status" and this file's ticket list are updated (what is done, what is left).

The whole UX effort is done when: all P0 and P1 tickets meet the above, the axe smoke run has zero serious/critical issues on the key pages, the demo video has been recorded from the P0 build, and Abiodun has signed off before any deployment.

## 6. Quick checks for reviewers

```bash
# issue counts in the review (kept in sync by hand when issues are closed)
grep -cE '^- \*\*\[(C|H|M|L)\] ' docs/ux-review.md
# nothing should reach for wallet connect
grep -rniE "wallet-adapter|connectWallet|useWallet" src | head
```
