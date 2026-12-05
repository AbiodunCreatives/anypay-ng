# AnyPay UX review (lead product designer pass)

**Reviewer role:** lead UI/UX designer, consumer crypto / fintech (calm money UX, emerging-market users, low-end Android, flaky networks).
**Date:** 5 Dec 2026 · **Branch:** `finish-hackathon` (PR #1) · **Build reviewed:** commit `d0c00b7` (merchant-led UI rebuild).
**Companion:** [`docs/HANDOFF-ux.md`](HANDOFF-ux.md) turns every finding below into an ordered, agent-ready ticket (UX-01 …).

## 0. How to read this

- **What I reviewed:** the demo renders in `docs/screenshots/` (`demo-*.png`, mobile 390×844 and desktop 1280×860) and the code that produced them. I did **not** run the app on a real phone, a throttled network or a screen reader. Anything about those is marked **(assumption)** or **(verify)**.
- **Not in the screenshots:** the quote timer / approve-in-wallet state and the failed state of the buyer checkout were not re-captured after the redesign. I reviewed them from code only. Ticket UX-24 adds those captures.
- **No research data.** There is no user research or analytics behind this. Where I describe "typical" behaviour of first-time crypto buyers or Nigerian merchants it is a **design assumption**, labelled as such, to be tested with 5 to 8 real shop owners and buyers before launch.
- **Severity:** **Critical** = misleads people about money or blocks the core flow. **High** = likely failure or confusion for many users, or a trust problem. **Medium** = friction, inconsistency, or accessibility gaps with workarounds. **Low** = polish.
- Issue IDs are `[C|H|M|L] SCREEN-NN`. Fix text is a recommendation; the exact change is in the HANDOFF ticket named in brackets.

## 1. Executive summary

AnyPay's visual language is now coherent: light grey canvas, white 24px cards, one lime accent, near-black pill buttons, big numerals, a calm gradient hero. The merchant journey is short (sign up, bank, QR) and the buyer journey keeps the scan-to-pay logic and safety verdicts intact. That is a good base.

The biggest problems are not visual:

1. **Honesty about demo payouts.** In mock mode the merchant is told "Payouts to Guaranty Trust Bank ••4821" and the buyer's timeline says "Naira sent to the merchant's bank", but no naira moves (and on mainnet, real USDC goes to `MERCHANT_WALLET`). The merchant app labels this Demo; the buyer checkout and the landing page do not, until after payment. This is the single most important fix. (CHK-01, LND-01)
2. **A real bug in the main merchant action.** On the New payment screen, any API error (or a 401) leaves the button stuck on "Creating…" and disabled until reload. (NEW-01)
3. **The buyer is spoken to in the merchant's jargon.** "Merchant gets 10.37 USDC" and "Paid on Solana" mean little to a shopper or a shop owner who has never used crypto. (CHK-02, DET-02)
4. **The merchant is not told the one thing they need: "it is safe to hand over the goods now".** (DET-01)
5. **Resilience for flaky networks is thin:** spinner-only loading, silent poll failures, no offline cue, no retry buttons, polling continues in hidden tabs. (ESL-01 to ESL-05)
6. **Accessibility gaps that are cheap to fix** (placeholder contrast, 40px segmented controls, icon-only nav, a sheet without a focus trap). (A11Y-01 to A11Y-06)
7. **Two parallel CSS systems** (buyer `ui.module.css`, merchant `merchant.module.css`) already drift. (SYS-01)

### 1.1 Top 10 priorities

| # | Priority | Ticket |
|---|---|---|
| 1 | Make demo payouts unmistakable to buyers and on the landing page, and never show "naira sent" promises without the Demo label | UX-02 |
| 2 | Fix the stuck "Creating…" button after an error on New payment | UX-01 |
| 3 | Say "Payment confirmed. You can hand over the goods." on the merchant screen, with payout status as secondary | UX-04 |
| 4 | Replace jargon on the buyer checkout ("Merchant gets … USDC") with plain, shop-first wording | UX-03 |
| 5 | Offline and slow-network resilience: offline banner, retry buttons, poll back-off and pause when hidden | UX-08 |
| 6 | Accessibility quick wins: contrast, 44px targets, visible nav labels, sheet focus trap | UX-05 |
| 7 | Sign-up/sign-in fixes: correct keyboard for phone numbers, a real "Sign in" path, resend code, auto-submit | UX-06 |
| 8 | Receipt fixes: show the real token symbol, one time format, readable reference | UX-07 |
| 9 | Re-verify with a code before changing the payout bank account | UX-12 |
| 10 | First-time buyer help: get a wallet, what the swap does, and the double-payment "Already paid" state | UX-15, UX-17 |

### 1.2 Issue counts

Counted from the tagged issues in this document (kept in sync by `grep` in the HANDOFF "definition of done"):

| Severity | Count |
|---|---|
| Critical | 3 |
| High | 22 |
| Medium | 59 |
| Low | 28 |
| **Total** | **112** |

## 2. Design principles used for this review

1. **Calm money.** Big, steady numerals; no urgency theatre; one clear next action per screen.
2. **Say what happened, say what is next.** Every state names the current step and what the user does now (or that they wait).
3. **Trust is shown, not claimed.** Verified account name, exact amounts, who receives what, a link to proof (Solscan), never present simulated data as real.
4. **Plain English.** Short sentences, no Solana jargon on the main path, explain "USDC" once, in context.
5. **Works on a ₦60k Android on patchy 3G/4G (assumption).** Small JS, no layout shift, tolerate slow responses, resume after drops.
6. **Thumb-first.** Primary actions in the lower half; targets at least 44×44 CSS px; no hover-only affordances.

## 3. Screen-by-screen review

### 3.1 Landing (`/`) · `demo-landing-mobile.png`, `demo-landing-desktop.png`

**Works:** the headline states the whole value in one breath; the highlighted phrase gives the page a focal point; the "example data" caption under the phone mock is honest; how-it-works is four short steps; the page holds up on desktop.

- **[C] LND-01** The only mention that payouts are simulated is 13px grey text in the last card ("Hackathon build… Demo"). A merchant or judge can read "Naira lands in your bank" in the H1 and believe it is live. *Fix:* add a visible Demo chip under the hero CTA ("Demo: naira payouts are simulated until PAJ Cash is connected"), driven by the same `PAYOUTS_MODE` flag, and remove it only when real PAJ is on. [UX-02]
- **[H] LND-02** "Sign in" in the header goes to the sign-up form (business name + contact). A returning merchant is asked for a business name that is then ignored. *Fix:* a separate `/merchant/signin` (contact + code only). [UX-06]
- **[M] LND-03** No statement of fees, limits or payout timing (₦300,000 per payment cap, how long naira takes, what AnyPay charges). Merchants decide on these. *Fix:* a "Good to know" strip: limit per payment, "no AnyPay fee during the demo" (only if true), expected payout time once PAJ is wired. Do not invent numbers: leave "to be confirmed" out of the UI and add the strip when the facts exist. [UX-13]
- **[M] LND-04** The phone mock repeats ₦265,000 / ₦250,000 style amounts that look like a real shop's data, with no caption on the mobile fold (the caption is far below the mock on small screens). *Fix:* put the "Example data" tag inside the mock card. [UX-02]
- **[M] LND-05** Both hero CTAs are good, but the secondary "How it works" anchor jumps without a visible focus target. *Fix:* `scroll-margin-top` and move focus to the section heading. [UX-05]
- **[L] LND-06** Four step cards use identical weight; step numbers (01-04) are low-contrast grey (`#b4b8c0`) on white. *Fix:* use `--text2` or drop numbers. [UX-05]
- **[L] LND-07** No trust footer (support contact, terms, privacy). Needed before any real launch. *Fix:* footer links (placeholders are fine until real pages exist, but do not link to nothing). [UX-18]

### 3.2 Onboarding step 1: sign up (`/merchant/signup`) · `demo-onboarding-1-signup.png`, `demo-onboarding-2-code.png`

**Works:** three-bar stepper plus "Step 1 of 3" text; one field per concern; no password; the demo-mode note on the code step is clear and explains the code.

- **[H] SUP-01** The contact field uses `inputMode="email"`. On Android this shows the email keyboard, which makes typing a phone number slower and error-prone, and phone is the primary identifier for many Nigerian shop owners (assumption). *Fix:* `inputMode="text"` with `autocomplete="username"`, or detect a leading digit and switch to `tel`. [UX-06]
- **[H] SUP-02** No way to resend the code, no countdown, no "wrong number?" shortcut other than the text link. If the first code is slow on a patchy network, the user is stuck. *Fix:* "Resend code" after a 30 second countdown; show the destination masked ("080••••7766"). [UX-06]
- **[M] SUP-03** The code field requires pressing Continue. *Fix:* submit automatically on the sixth digit, keep the button for accessibility. [UX-06]
- **[M] SUP-04** Business name is required up front, before the user has seen any value. Fine for the demo, but note it blocks returning users (see LND-02). *Fix:* ask business name only when creating the account (new contact). [UX-06]
- **[M] SUP-05** Errors appear as a red line below the form, far from the field on small screens, and are not tied to the input with `aria-describedby`. *Fix:* per-field errors, `aria-invalid`, focus the first invalid field. [UX-05]
- **[L] SUP-06** The back button on step 1 goes to `/`; there is no way back from the code step except the text link. Acceptable, but add an explicit back control. [UX-06]
- **[L] SUP-07** Placeholder text (`#8d929b` on `#f6f7f8`, about 3:1) fails WCAG AA for placeholder contrast guidance. *Fix:* darken to about `#6b7079`. [UX-05]

### 3.3 Onboarding step 2: add bank (`/merchant/onboarding/bank`) · `demo-onboarding-3-bank-picker.png`, `demo-onboarding-4-bank-verified.png`, `demo-bank-not-found.png`

**Works:** bank picker as a bottom sheet with search; the account name appears with a tick before the user can continue; the button label "Yes, this is my account" frames it as a confirmation; the "Payouts are sent by PAJ Cash. You never hold crypto." note; the server re-checks on save.

- **[H] BNK-01** "We couldn't find that account" and "couldn't check right now" have no action. The user must edit the number to retrigger. *Fix:* a "Try again" button for the unavailable state and a clear "Check the bank and the 10 digits" with the chosen bank name echoed. [UX-13]
- **[H] BNK-02** The verified name is shown, but nothing helps the merchant notice a **mismatch with their business** (paying out to the wrong person is the real risk). *Fix:* a one-line prompt under the name: "Payouts go only to this name. Not yours? Choose another account." [UX-13]
- **[M] BNK-03** The bank list is alphabetical with 19 banks and no popular/recent group; on a small screen the target bank can need scrolling or typing. *Fix:* "Popular" group first (assumption: the large retail banks and the main wallets/fintech MFBs), search keeps working. The real list comes from PAJ. [UX-13]
- **[M] BNK-04** The picker is `role="dialog"` with `aria-modal` but there is no focus trap and focus does not return to the trigger on close. *Fix:* trap focus, restore it, make the page behind `inert`. [UX-05]
- **[M] BNK-05** "Checking with your bank…" has no timeout. A hung request leaves a spinner forever. *Fix:* 10 second timeout to the unavailable state. [UX-08]
- **[L] BNK-06** The bank logo is two initials on a hashed colour, which can look like a real brand mark and is inconsistent per bank. *Fix:* neutral initials chip until real logos are licensed. [UX-13]
- **[L] BNK-07** Pasting "0123 456 789" works (digits are cleaned), but the field shows no grouping. *Fix:* optional visual grouping 3-3-4. [UX-13]

### 3.4 Onboarding step 3: success · `demo-onboarding-5-done.png`

**Works:** the celebratory badge with soft confetti, the stepper at 3 of 3, the bank chip for confirmation, one primary button. It matches the "calm, rewarding" brief.

- **[M] OK-01** The headline repeats the business name with a long name wrapping to two lines ("You're all set, Funke Phones"). Long names will wrap worse. *Fix:* "You're all set" with the business name on its own line, truncated. [UX-05]
- **[M] OK-02** It does not tell the merchant the next concrete step or how long naira takes. *Fix:* secondary text "Next: create your first payment. Naira arrives in <time> after the buyer pays" only when the time is known (not in mock mode, where say "Demo: simulated"). [UX-13]
- **[L] OK-03** Confetti is static decoration; if used, animate once and respect `prefers-reduced-motion` (already global). *Fix:* optional one-shot animation. [UX-20]

### 3.5 Dashboard (`/merchant`) · `demo-dashboard-mobile.png`, `demo-dashboard-desktop.png`

**Works:** the hierarchy is right: who you are, the day's total, the one primary action, then the list. The gradient card is the single moment of colour. Status pills combine colour with text and a dot. The "Payouts to Bank ••4821" line reassures.

- **[H] DSH-01** "Received today" is the sum of naira prices of payments verified on Solana, not naira that has reached the bank. For a payout that is still processing (or failed) the number overstates what the merchant has. *Fix:* split into "Received today" and a smaller "In transit to your bank: ₦X" (and flag failed payouts). [UX-04]
- **[H] DSH-02** Load and error states are a bare spinner or "We couldn't load your payments. Retrying…" with no button and no sign of whether the device is offline. *Fix:* skeleton cards, offline banner, "Try again" button, last-updated time. [UX-08, UX-10]
- **[M] DSH-03** The nav is four icons with no labels; Home/Payments/Bank/Settings meanings are guessable but "Bank" vs "Settings" overlap. *Fix:* labels under the icons (or the active tab label), and merge "Change bank" into one place. [UX-05]
- **[M] DSH-04** Filters are "All / Open / Paid", but pills say "Waiting / Naira sent / Failed". "Open" is not a word the pills use, and Failed/Expired are invisible under any filter except All. *Fix:* "All / Waiting / Paid / Needs attention". [UX-14]
- **[M] DSH-05** The "Failed" pill (payout error) is alarming and offers no action or explanation. *Fix:* tapping opens detail with a "What happened and what to do" panel. [UX-04]
- **[M] DSH-06** Times read "Today, 11:07 PM" in lists but "5 Dec 2026, 21:24 WAT" in detail: 12-hour vs 24-hour mix. *Fix:* one formatter, 12-hour with AM/PM everywhere, "WAT" shown in detail views. [UX-07]
- **[M] DSH-07** Polling every 5 seconds continues in hidden tabs and when offline. *Fix:* pause on `visibilitychange`, back off after errors. [UX-08]
- **[L] DSH-08** The "2 payments" white pill on the gradient card reads like a button. *Fix:* make it plain text or make it a link to Payments filtered by today. [UX-14]
- **[L] DSH-09** The demo badge sits between the name and the card and pushes content down. Fine, but consider a slim top banner for consistency with the checkout. [UX-02]

### 3.6 Payments list (`/merchant/payments`) · `demo-payments.png`

**Works:** same row component as the dashboard, the lime-selected segmented filter is clear, the empty state has an icon and an action hint.

- **[M] PAY-01** No date grouping, search or "load more"; the list is capped at 300 server-side without telling the user. *Fix:* "Today / Yesterday / date" headers, search by note, load more. [UX-14]
- **[M] PAY-02** Segmented control height is 40px (below the 44px target), and the `role="tablist"` pattern has no arrow-key behaviour or tab panel link. *Fix:* 44px, arrow keys (or use buttons with `aria-pressed`). [UX-05]
- **[L] PAY-03** Rows with no note show "Payment" for every item, which is not scannable. *Fix:* show the short reference ("#A1B2C3") as secondary text. [UX-14]
- **[L] PAY-04** No export of sales (CSV) which a shop will want for bookkeeping. [UX-23]

### 3.7 New payment keypad (`/merchant/new`) · `demo-new-payment.png`

**Works:** the large amount, the 3×4 rounded keypad, the note field above, a single disabled-until-valid CTA, physical keyboard support. The keypad is the best-feeling screen in the app.

- **[C] NEW-01** After any failed create (API error, rate limit, bank missing, expired session), `busy` is never reset: the button stays "Creating…" and disabled until reload. This is the merchant's core action. *Fix:* reset `busy` in a `finally`; keep the error visible and the amount intact; handle `BANK_REQUIRED` with a link to add a bank. [UX-01]
- **[H] NEW-02** Tapping the note field opens the system keyboard, which covers the keypad and the CTA, and the amount scrolls away. *Fix:* put the note behind a small "Add a note" row that opens a sheet, or keep the note below the CTA. [UX-11]
- **[M] NEW-03** The disabled CTA gives no reason. When the amount is zero, or over the ₦300,000 limit, say so next to the button. (The limit message exists but only replaces the helper line.) *Fix:* inline reason below the button with `aria-live`. [UX-11]
- **[M] NEW-04** The merchant cannot see what the buyer will pay in USDC or the rate used before creating the link. Transparency builds trust with merchants who understand the rate lock. *Fix:* small "≈ 10.37 USDC at ₦1,446.12 (CoinGecko), locked for 10 minutes" line once an amount is entered, fetched from a lightweight quote endpoint (do not hardcode numbers). [UX-11]
- **[M] NEW-05** `aria-live="polite"` on the amount announces every digit. *Fix:* announce the final value on pause (debounced) or only on blur. [UX-05]
- **[L] NEW-06** The decimal key is rarely needed for naira (kobo) and costs a prime keypad slot. *Fix:* keep, but consider quick amounts (₦1,000 / 5,000 / 10,000) as chips. [UX-11]
- **[L] NEW-07** No haptic or pressed feedback beyond a colour change; use `navigator.vibrate(5)` where supported. [UX-20]

### 3.8 Payment ready (`/merchant/payments/[id]`, waiting) · `demo-payment-ready.png`

**Works:** the amount repeats what the merchant typed, the QR card has a centred brand mark and the shop's name beneath it, WhatsApp and Copy are the two obvious ways to share, and the timeline is live.

- **[H] RDY-01** No full-screen QR mode. In a shop the phone is held up to a customer; a 248px QR in a scrolling page is hard to scan on a dim screen. *Fix:* "Show full screen" that enlarges the QR on white with the amount, and keeps the screen awake where supported. [UX-11]
- **[H] RDY-02** No countdown for the link's lifetime and no way to cancel/void a payment. A merchant who made the wrong amount cannot withdraw it. *Fix:* "Expires in 28:59" and a "Cancel this payment" action (server must support a cancelled state). [UX-11]
- **[M] RDY-03** "Share on WhatsApp" is labelled "WhatsApp"; the intent is a share. *Fix:* "Share on WhatsApp" label, plus `navigator.share` where available. [UX-11]
- **[M] RDY-04** The timeline subtitle repeats the bank and "Demo: simulated" under step 3 only; the user may miss the Demo status at the top. Fine inside the card, but the page-level Demo badge is hidden while waiting (only shown after payment). *Fix:* show the badge on the waiting state too. [UX-02]
- **[M] RDY-05** The page polls `/api/payments/[id]/status` (which runs on-chain detection) every 3 seconds with no back-off. *Fix:* back-off and pause when hidden (UX-08).
- **[L] RDY-06** The back arrow goes to the dashboard, not the list the user came from. [UX-14]

### 3.9 Merchant payment detail / receipt (paid) · `demo-payment-paid.png`

**Works:** celebratory badge state, large amount, a receipt card with dashed separators, Download receipt as the primary action.

- **[H] DET-01** The screen says "Naira sent" (when complete) or "Paid on Solana" but never says what the merchant should do: **it is safe to hand over the goods once Solana has confirmed**. *Fix:* a first-line banner "Payment confirmed. You can hand over the goods." and demote the payout to a secondary status. [UX-04]
- **[H] DET-02** "Paid on Solana" and "USDC received" are crypto-native labels. A shop owner thinks in naira. *Fix:* "Payment confirmed" as the title; keep "Verified on Solana" as a small proof link; show USDC only in the detail rows. [UX-03, UX-04]
- **[M] DET-03** The failed-payout state has the timeline step "Payout failed. We'll retry it", a promise we cannot keep in the current build. *Fix:* only promise a retry when retry exists; otherwise "Contact support with reference X". [UX-04]
- **[M] DET-04** The reference shows only 10 characters (`demoPaidPa`) in monospace with no copy button; it is the thing a merchant quotes to support. *Fix:* upper-case groups of 4 and a copy button. [UX-07]
- **[M] DET-05** Download receipt uses the browser print dialog. On Android Chrome that is "Save as PDF" but it is not discoverable. *Fix:* label "Download or print receipt" and test the print stylesheet at A4. [UX-07]
- **[L] DET-06** The "Buyer receipt" link is not explained. *Fix:* "Open the buyer's receipt page". [UX-07]

### 3.10 Buyer checkout (`/pay/[id]`) · `demo-buyer-checkout-scan.png`, `demo-buyer-checkout-desktop.png`, `demo-buyer-checkout-choose.png`, `demo-buyer-confirming.png`, `demo-buyer-paid.png`

**Works:** the shop name and naira amount lead; a step indicator; the token picker with plain verdicts ("Can pay", "Careful", "Can't pay") and a reason for blocked tokens; the QR with an "Open in wallet" button on a phone; the status timeline; the "Nothing to connect" reassurance; devnet/mainnet pill.

- **[C] CHK-01** For bank-settled merchants the confirming timeline shows "Naira sent to the merchant's bank" (greyed) before payment, and after payment, in mock mode, only a small line says "Demo: payout simulated". The buyer is told the shop gets naira in its bank in a build where that is simulated. *Fix:* show a visible Demo chip at the top of the checkout while `PAYOUTS_MODE=mock`, and never show the naira-to-bank step in mock mode without it. [UX-02]
- **[H] CHK-02** "Merchant gets 10.37 USDC" is the second line under the naira amount. A buyer asks "why is the shop getting dollars?" and may think they are being overcharged. *Fix:* lead with "Pay Adebayo Gadgets ₦15,000"; below, "You'll pay about 10.37 USDC (₦1 = …), the shop receives ₦15,000 in its bank" (wording depends on mock/real). Explain "USDC" once with a "What is USDC?" tooltip: "A digital dollar. We swap your token to it for you." [UX-03]
- **[H] CHK-03** First-time buyers who do not have Phantom/Solflare have no help. "Scan with Phantom, Solflare or any Solana Pay wallet" assumes they have one. *Fix:* a collapsed "Don't have a wallet?" help sheet (get Phantom or Solflare, fund it, come back and scan), with links to the official stores only. [UX-15]
- **[H] CHK-04** Double payment: if a buyer approves two quotes within seconds both can land (open audit item). There is no "Already paid" state for the second scan. *Fix:* server guard plus a clear "This payment is already complete" page; see HANDOFF double-payment guard. [UX-17]
- **[M] CHK-05** The step indicator says "Step 2 of 3 · Scan and approve", but the QR/scan state, the approve state and the confirming state are one step each in the bar and the labels change in odd ways. *Fix:* three named steps (Choose token, Scan and approve, Done) with consistent labelling. [UX-15]
- **[M] CHK-06** The quote timer (during approve) is visible only after a scan; there is no copy that tells the buyer why the price changes and what happens when it expires ("Scan again for a fresh quote" exists in errors). *Fix:* "Price held for 0:24" with a plain explanation on tap, and an automatic fresh quote on expiry (verify current behaviour). [UX-15]
- **[M] CHK-07** On the token list, a balance is not shown (no wallet is connected, by design), so buyers cannot tell which token they can afford before scanning. The "a token the wallet doesn't hold" error is the recovery path. *Fix:* make that error friendly and actionable: "You don't have enough SOL. Try another token." and return to the picker. [UX-15]
- **[M] CHK-08** "Link valid for 28:59" mixes link lifetime with quote lifetime in the same table. *Fix:* separate "Price held for" from "Link expires in". [UX-15]
- **[M] CHK-09** The devnet pill ("Devnet · test funds") is correct for a test build, but a **mainnet amber pill is a warning** to non-technical buyers. *Fix:* on mainnet show nothing, or a calm padlock "Secure payment"; keep the pill for devnet only. [UX-02]
- **[L] CHK-10** The QR has no brand mark, unlike the merchant's QR. Not required (Solana Pay QR density), but consider consistency. [UX-20]
- **[L] CHK-11** Network failures during polling are silent **(verify in code)**. [UX-08]

### 3.11 Buyer receipt (`/pay/[id]/receipt`) · `demo-buyer-receipt.png`

**Works:** clear "Paid" header, the amount, line-by-line rows, naira-to-bank status with the Demo caveat, a "Trouble with your payment?" card, Download receipt, Solscan link.

- **[H] BRC-01** "Paid with" shows `SOL` for SOL swaps but the literal word "tokens" for every other token (e.g. "0.0712 tokens" for BONK) because the label is derived from the mint check. The attempt already stores `inputSymbol`. *Fix:* use `attempt.inputSymbol` (sanitised) everywhere. [UX-07]
- **[M] BRC-02** Date is 24-hour ("20:58 WAT") while the dashboard is 12-hour. [UX-07]
- **[M] BRC-03** "Trouble with your payment?" says "contact the merchant" but gives no contact route (privacy trade-off: we hold their email/phone). *Fix:* a "Message the shop" action that opens WhatsApp/mailto only if the merchant opted to show a contact, or a support address. [UX-18]
- **[M] BRC-04** The bank name and last four digits of the merchant's account are public to anyone with the receipt link. Receipt ids are unguessable (22 chars) but links get shared. *Fix:* show only the bank name; keep last-4 in the merchant view. [UX-07]
- **[L] BRC-05** "Delayed" is used for a payout error; if a payout fails the buyer cannot act. Word it "The shop's payout is being sorted out. You don't need to do anything." [UX-07]

### 3.12 Bank settings (`/merchant/bank`) · `demo-bank.png`, `demo-bank-not-found.png`

**Works:** the bank is shown as a card with a Verified chip, masked number and holder name; change requires re-verification.

- **[H] BST-01** Changing the payout account needs only the existing session. If a phone or session is compromised, payouts can be redirected. *Fix:* require a fresh sign-in code before saving a new account, and tell the merchant by message when it changes. [UX-12]
- **[M] BST-02** No warning about in-flight payouts when changing accounts ("Payments already confirmed go to the old account"). [UX-12]
- **[M] BST-03** "Bank" and "Settings" both have "Change bank account". *Fix:* one place. [UX-05]
- **[L] BST-04** No eye/reveal by design (the full number never reaches the browser). Keep, but explain with "For your security we only show the last 4 digits". [UX-12]

### 3.13 Settings (`/merchant/settings`) · `demo-settings.png`

**Works:** compact list; sign out; shows Demo for payouts and sign-in.

- **[M] STT-01** Business name and contact cannot be edited; no support/help link; no terms/privacy. [UX-18]
- **[M] STT-02** Sign out is immediate with no confirmation, and it is a white button identical in weight to secondary actions. Acceptable, but add a confirm on shared devices (shop counters are shared). [UX-18]
- **[L] STT-03** "Sign-in: Demo code" row is a developer detail; hide it outside demo. [UX-02]

### 3.14 Empty, loading and error states

- **[H] ESL-01** Loading is a spinner only on dashboard, payments, bank and settings; content jumps in. *Fix:* skeletons that match the final layout. [UX-10]
- **[H] ESL-02** No offline detection anywhere. On flaky networks the polling fails silently and the merchant sees stale "Waiting" when the buyer has paid. *Fix:* an `online/offline` banner and a "last updated 2 min ago" label. [UX-08]
- **[M] ESL-03** Error messages exist (`errorCopy`) but have no recovery action (no Retry buttons). *Fix:* every error block gets a primary recovery action. [UX-08]
- **[M] ESL-04** Expired link (buyer) says "Ask the shop for a new one" with no way to contact them. [UX-18]
- **[M] ESL-05** 404 / not-found pages are the default Next.js screen, un-styled. *Fix:* branded not-found and error boundary pages. [UX-10]
- **[L] ESL-06** The empty state for the payments list is good; the dashboard's first-run (no payments) should show a guided "Create your first payment" card. [UX-14]

### 3.15 Desktop

- **[M] DSK-01** Merchant pages on desktop are a single 440px column centred on a large grey canvas, with the floating nav pill under the column. It works but wastes space and the pill floats in the middle of the viewport bottom. *Fix:* from 1024px up, a left rail (labels visible) and a two-column dashboard (summary + list), or at least a framed "phone" container. [UX-09]
- **[L] DSK-02** The buyer checkout on desktop is excellent for scanning with a phone. Keep. Add keyboard shortcuts? Not needed.
- **[L] DSK-03** Landing desktop is good; hero H1 is three lines and strong. No change.

## 4. Cross-cutting

### 4.1 Design tokens and system consistency

- **[H] SYS-01** Two CSS systems: `ui.module.css` (buyer; legacy class names restyled with tokens) and `merchant.module.css` (merchant). Buttons, inputs, pills, cards, lines and timelines exist twice with different radii (18px vs 24px), heights (52px vs 58px), and spacing. They will drift further. *Fix:* one token file and a small primitives set (Button, Input, Card, Pill, Sheet, Timeline, Lines), then migrate buyer pages. [UX-16]
- **[M] SYS-02** Many literal colours (`#fff`, `#e6e8eb`, `#fff1da`, `#e3f6ea`) bypass tokens, so dark mode is not "ready". *Fix:* semantic tokens (`--surface`, `--surface-muted`, `--status-warn-bg`…). [UX-16]
- **[M] SYS-03** `--brand` is aliased to ink for legacy classes; the real accent is `--accent`. *Fix:* rename and delete aliases once migrated. [UX-16]
- **[M] SYS-04** Type scale is ad hoc (11 to 60px in many places). *Fix:* a 6-step scale (12/14/16/20/28/44) and a numeral style for money. Minimum 14px for anything that carries meaning (pill labels are 12px). [UX-05, UX-16]
- **[L] SYS-05** Elevation: shadows differ across cards; define two levels. [UX-16]
- **[L] SYS-06** Motion: `pop`, `spin`, `fadeUp`, `sheetUp` are defined in two files; reduced-motion handled globally (good). Consolidate. [UX-16]

### 4.2 Information architecture and navigation

- **[M] IA-01** Primary action "New payment" lives only on the Home tab. On Payments/Bank/Settings the merchant must go back to Home. *Fix:* a persistent centre "+" in the nav (five slots) or a floating action on Payments. [UX-14]
- **[M] IA-02** Home and Payments overlap (both list payments); Bank and Settings overlap. Four tabs for a small app. *Fix:* Home (summary + recent), Payments, New (centre), Account (bank + settings). [UX-14]
- **[L] IA-03** After creating a payment the back arrow returns to Home; make "Done" the explicit exit and keep the payment reachable from Payments. [UX-11]

### 4.3 Accessibility (WCAG 2.2 AA) summary

- **[H] A11Y-01** Icon-only nav (no visible labels). `aria-label` exists, but low-literacy and low-vision users need labels. [UX-05]
- **[M] A11Y-02** Contrast: placeholder `#8d929b` on `#f6f7f8`, step numbers `#b4b8c0`, the zero-state amount `#b4b8c0`, and `--text3` (`#6b7079`) on `#f1f2f4` at 13px (about 4.5:1, borderline). *Fix:* darken to meet 4.5:1 for text and 3:1 for UI; verify with a contrast checker. [UX-05]
- **[M] A11Y-03** Target sizes: segmented buttons 40px, text buttons about 36px, "See all" link small. Minimum 44px. [UX-05]
- **[M] A11Y-04** Sheet focus management (BNK-04) and `role="tab"` semantics without keyboard behaviour (PAY-02). [UX-05]
- **[M] A11Y-05** Status uses colour + text (good), but the timeline "active" state is a spinner without text for screen readers beyond `aria-current`. Add visually hidden "In progress". [UX-05]
- **[L] A11Y-06** Add a skip link on desktop pages and set `<title>` per route (currently one global title). [UX-05]

### 4.4 Trust and safety messaging for first-time crypto buyers

Assumption: many buyers have used a wallet but never a "scan-to-swap" flow, and fear "wallet drainer" scams.

- **[H] TRUST-01** The strongest reassurance ("Nothing to connect. You approve one payment for the exact amount") is present but in grey body text. Elevate it as three short lines with icons under the QR: "No wallet connect", "One approval, exact amount", "Your wallet shows what you pay." [UX-15]
- **[M] TRUST-02** Explain the swap once: "Your token is swapped to USDC inside the same payment. If the swap fails, nothing is taken except a tiny network fee." (matches the safety design; verify wording against the audit before publishing). [UX-15]
- **[M] TRUST-03** Show the receiving shop's verified identity on the buyer checkout (name is shown; add "Verified bank account holder: ADEBAYO G…" only when real PAJ resolution is live, never in demo). [UX-02]
- **[M] TRUST-04** Where the numbers come from: "Data by CoinGecko API" is an attribution link in 12px; fine, but add "Live rate" with an updated time. [UX-03]

### 4.5 Buyer journey (end to end)

1. Receives link or scans shop QR → checkout. **Gap:** no demo notice (CHK-01), jargon (CHK-02).
2. Chooses token. **Works**; verdict copy is good. **Gap:** no balance hints (CHK-07).
3. Scans / opens in wallet. **Gap:** no wallet help (CHK-03).
4. Approves in wallet. **Gap:** quote timer explanation (CHK-06).
5. Confirming → Paid. **Works**; payout step honest only with Demo (CHK-01).
6. Receipt. **Gap:** token label bug (BRC-01), time format (BRC-02).
7. Recovery paths: failed, expired, double payment (CHK-04), offline (CHK-11).

### 4.6 Merchant journey (end to end)

1. Landing → sign up. **Gap:** honesty (LND-01), keyboard (SUP-01), sign in (LND-02).
2. Code → bank → success. **Works**; gaps BNK-01/02.
3. Dashboard → New payment. **Bug** NEW-01; gaps NEW-02/04.
4. Show QR / WhatsApp. **Gap:** full-screen QR (RDY-01), cancel (RDY-02).
5. Wait → paid → hand over goods. **Gap:** DET-01.
6. Payout status → failed? **Gap:** DSH-05, DET-03.
7. Change bank → **Gap:** BST-01.

### 4.7 Microcopy guide

Plain English, short sentences, no Pidgin (as requested), no Solana jargon on the main path. Tone: calm, specific, reassuring, never alarmist.

| Where | Today | Recommended |
|---|---|---|
| Buyer hero sub | "Merchant gets 10.37 USDC" | "The shop receives ₦15,000" + "You pay about 10.37 USDC" |
| Merchant paid title | "Paid on Solana" | "Payment confirmed" (sub: "Verified on Solana") |
| Merchant paid helper | none | "You can hand over the goods now." |
| Payout step | "Naira sent to your bank" | "Naira on its way to your bank" → "Naira sent to your bank" (Demo: "Demo only: no real naira is sent") |
| Failed pill | "Failed" | "Needs attention" (payment) / "Payout delayed" (payout) |
| Filter | "Open" | "Waiting" |
| WhatsApp button | "WhatsApp" | "Share on WhatsApp" |
| Send code | "Send me a code" | "Send code" (new) / "Sign in" (returning) |
| Bank lookup fail | "We couldn't find that account." | "We couldn't find that account at Zenith Bank. Check the 10 digits or the bank." + Try again |
| Token blocked | (existing verdicts) | keep; add "Try SOL or USDC instead" action buttons |
| Expired link | "Ask the shop for a new one." | same + "Nothing was charged." (already there) |
| Network error | "We couldn't reach the server…" | "No connection. We'll keep trying. Your payment isn't affected." (only when true) + Retry |
| Time | "Today, 11:07 PM" / "21:24 WAT" | "Today, 11:07 PM" / "5 Dec 2026, 9:24 PM WAT" |
| Money | "₦15,000", "₦1,446.12" | keep: ₦ prefix, thousands separators, kobo only when needed |

Naira and WAT conventions: ₦ prefix, no space, en-NG grouping; show kobo only when non-zero; always show "WAT" on absolute times in detail/receipt views; never mix 12 and 24-hour.

### 4.8 Low-end Android, slow networks, small screens (assumptions, to verify)

- **[M] PERF-01** Verify at 360×640 and 320 wide: the keypad plus note plus CTA (about 690px tall at 390 wide) will overflow a 640px-high viewport. *Fix:* shrink key height to 56px under 700px height. [UX-05]
- **[M] PERF-02** Gradients and large blur shadows are used on cards and the nav; fine on modern phones, may jank on very low-end GPUs (assumption). *Fix:* measure; flatten shadows under `prefers-reduced-motion` or a `low-end` heuristic. [UX-19]
- **[M] PERF-03** `qrcode` is bundled into the merchant payment page and checkout; lazy-load it. Measure bundle size before deciding anything else. [UX-19]
- **[M] PERF-04** No offline shell or install prompt; a PWA would help repeat merchants (P2). [UX-21]
- **[L] PERF-05** Fonts: Geist via `next/font` is self-hosted at build; consider `display: swap` and subsetting (check current config). [UX-19]

### 4.9 Dark mode readiness (optional)

Not required for the hackathon. With SYS-02 done (semantic tokens), a dark theme is a token swap. Keep the lime accent and ensure the gradient card has a dark variant. [UX-20]

## 5. What not to change

The keypad, the verified-name tick on the bank step, the single lime accent, the gradient hero used once, the pill status system, and the "Nothing to connect" buyer copy are working. Do not add more accent colours or more cards. The scan-to-pay logic and safety checks must stay untouched by UX work.

## 6. Open questions for the product owner

1. In real PAJ mode, how long do naira payouts take, and are there payout limits? The UI must not promise a time until this is known.
2. Will merchants show a public contact on receipts (BRC-03)?
3. Is a cancel/void state acceptable on the payment model (RDY-02)? It needs a server change.
4. Who handles support after launch (contact in footer, WhatsApp)?
