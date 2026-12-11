# Rempa — Pay with any Solana token

**Merchants price in naira. Shoppers pay with any liquid Solana token. The merchant receives naira in their bank via PAJ Cash.**

Built for the **Long Tail — CoinGecko API × Superteam Consumer Apps** hackathon (Consumer Apps track).
Built from scratch during the hackathon (from 1 Dec 2026), solo, by [@bioduncrypt_](https://x.com/bioduncrypt_).

Live app: _[deploy URL here]_ · Video: _[video URL here]_

## What it does

- **The merchant prices in naira.** They type ₦15,000 at `/merchant/new`; CoinGecko's live USDC/NGN rate turns it into an exact USDC amount, locked for the life of the link.
- **The shopper pays with any liquid Solana token, without connecting a wallet.** They pick a token (CoinGecko on-chain data gates out thin, stale or bonding-curve tokens in plain words), then scan a Solana Pay QR, or tap "Open in wallet" on a phone, and approve one payment in their wallet. Jupiter swaps the chosen token to USDC in the same transaction.
- **The merchant gets naira, backed by an exact on-chain USDC payment.** The swap and the payment are one transaction. The USDC goes to the deposit address of a PAJ Cash offramp order opened for that one payment, and PAJ pays the naira into the merchant's bank. A payment is only marked paid after the confirmed transaction is read back and the USDC balance change at that address is checked.

---

## Merchant flow (UI rebuilt 5 Dec)

**Shops price in naira, buyers scan a Solana Pay QR and pay with any Solana token, and the shop gets naira in its bank via PAJ Cash.**

1. `/merchant/signup`: business name + email, then a 6-digit sign-in code sent by email (Resend). Code sends are rate limited per email.
2. `/merchant/onboarding/bank`: pick a bank (list from PAJ), type 10 digits, PAJ registers the account and returns the bank's account name, "Yes, this is my account".
3. `/merchant` dashboard: "Received today", payout bank, New payment, recent payments with status pills (Waiting / Paid / Naira sent / Failed) and All / Open / Paid filters.
4. `/merchant/new`: naira keypad + note, then `/merchant/payments/[id]` with a Solana Pay QR (the same transaction-request link as checkout, USDC by default; Phantom/Solflare show the business name), Share on WhatsApp, Copy link and a live timeline (Waiting for payment, Paid on Solana, Naira sent to your bank).
5. `/p/[slug]`: the shop's static QR. It is a normal web link for the phone camera: the buyer types the amount and gets a checkout.
6. Buyer: `/pay/[id]` (unchanged scan-to-pay logic) and `/pay/[id]/receipt` (Download receipt).

> **Payouts are real (PAJ Cash v2).** On the first wallet scan of a payment, the server opens exactly one PAJ offramp order for it (inside a per-payment lock, with a set-if-absent claim key, idempotent on the payment id). The transaction sends the USDC to that order's address; confirmation and page views never create orders. Order status comes from PAJ's signed webhook (`/api/webhooks/paj`) and a throttled read-only refresh.

## UX review and implementation plan

- [`docs/ux-review.md`](docs/ux-review.md): screen-by-screen UX/UI review with severities, microcopy guide and top-10 priorities.
- [`docs/HANDOFF-ux.md`](docs/HANDOFF-ux.md): ordered tickets (UX-01 …) for the next agent, plus the real PAJ wiring plan and definition of done.

## Screenshots

These are renders from the earlier pre-launch build (the demo seed and screenshot scripts were removed when demo mode was dropped), not from a live payment.

| Landing | Add bank | Dashboard | New payment |
|---|---|---|---|
| ![Landing](docs/screenshots/demo-landing-mobile.png) | ![Add bank](docs/screenshots/demo-onboarding-4-bank-verified.png) | ![Dashboard](docs/screenshots/demo-dashboard-mobile.png) | ![New payment](docs/screenshots/demo-new-payment.png) |

| Payment ready | Paid | Buyer checkout | Buyer receipt |
|---|---|---|---|
| ![Payment ready](docs/screenshots/demo-payment-ready.png) | ![Paid](docs/screenshots/demo-payment-paid.png) | ![Checkout](docs/screenshots/demo-buyer-checkout-scan.png) | ![Receipt](docs/screenshots/demo-buyer-receipt.png) |

Replace with real-run screenshots (and a real wallet scan) before submitting.

---

## Setup

### 1. Prerequisites

- Node.js 20+, pnpm 9+
- A [CoinGecko Analyst API key](https://www.coingecko.com/en/api) (claim from the hackathon Tally form)
- A [Jupiter API key](https://developers.jup.ag/portal) (Free tier)
- A keyed Solana mainnet RPC URL (Helius, QuickNode, Triton)
- A PAJ Cash business API key and webhook secret
- An Upstash Redis database (REST URL + token)
- A Resend API key and a verified sending domain
- A public **https** URL for real scans (wallets only accept https transaction-request links): the Vercel deploy, or a tunnel to `pnpm dev`

### 2. Clone and install

```bash
git clone https://github.com/AbiodunCreatives/anypay-ng
cd rempa
pnpm install
```

### 3. Configure

```bash
cp .env.example .env.local
# Required: COINGECKO_API_KEY, JUPITER_API_KEY, SOLANA_RPC_URL, APP_ORIGIN,
# PAJ_API_KEY, PAJ_WEBHOOK_SECRET, RESEND_API_KEY, RESEND_FROM,
# UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (production; local dev can use PAYMENTS_STORE=file)
```

> **No demo or mock mode.** The app needs real keys to run; in production every storage call fails with a clear error if Redis is not configured. The test suite needs none (PAJ, CoinGecko and Jupiter are faked with MSW, see Tests).

### 4. Run locally

```bash
pnpm dev
# Open http://localhost:3000
```

Sign up at `/merchant/signup`, add a bank, then create a payment link at `/merchant/new`.

### 5. Dry runs (no signing)

```bash
DRYRUN_SHOPPER=<your-public-key> pnpm dryrun 15000 ngn
# Hits real mainnet APIs, simulates the tx, prints all amounts. No wallet needed.

DRYRUN_SHOPPER=<your-public-key> pnpm dryrun:scan <base-url> <paymentId> [tokenMint]
# Plays the wallet's side of the Solana Pay transaction request against a running app:
# GET (label/icon), POST {account}, decodes and simulates the returned tx, reads status.
```

---

## How CoinGecko API is used

CoinGecko drives four things:

**1. Fiat → USDC rate**
`GET /simple/price?ids=usd-coin&vs_currencies=ngn` gives the NGN/USDC rate. The USDC target is `ceil(fiatAmount / fiatPerUsdc)` — always rounded up so the merchant is never short-changed. The rate is cached 60 s and rejected if it's older than 10 minutes.

**2. Token list and estimates (no wallet needed)**
The shopper never connects a wallet, so the checkout offers USDC, SOL and a short list of liquid tokens (`src/config/tokens.ts`), plus any mint they paste. Each gets a live verdict from the endpoints below and an estimated amount from its CoinGecko price. Balances are only checked when the wallet scans (RPC `getTokenAccountsByOwner` for the scanning account).

**3. Liquidity gate — which tokens are safe to swap**
`GET /onchain/networks/solana/tokens/multi/{mints}` returns `total_reserve_in_usd`, `last_trade_timestamp` and `launchpad_details` for each token. These power the hard-stop rules that protect shoppers from thin or manipulated pools.

**4. Fresh price at quote time**
`GET /onchain/simple/networks/solana/token_price/{mints}` gives the live USD price for the token the shopper picked. The swap's effective cost is compared against it (rule L6). `GET /simple/supported_vs_currencies` fills the merchant's currency list.

| Feature | CoinGecko endpoint |
|---|---|
| Fiat to USDC amount | `/simple/price` |
| Currency list | `/simple/supported_vs_currencies` |
| Liquidity and launch status | `/onchain/networks/solana/tokens/multi/{addresses}` |
| Fresh price at quote time | `/onchain/simple/networks/solana/token_price/{addresses}` |

The client also has `/onchain/wallets/{address}/balances`, `/onchain/networks/solana/tokens/{address}/info` and `/key` helpers, but the payment flow does not call them.

Without CoinGecko the app fails closed: it cannot price, list or approve a token.

**Attribution:** Every screen showing a CoinGecko-derived figure includes "Data by CoinGecko API" linked to `https://www.coingecko.com/en/api`.

### Liquidity thresholds and why

| Rule | Threshold | Reason |
|---|---|---|
| L0 NO_PRICE | — | Can't price without data |
| L1 THIN_LIQUIDITY | reserve < $50,000 | At $50k reserve (~$25k per side), a $100 swap moves the price ~0.4%, inside the 1% impact budget |
| L2 THIN_FOR_AMOUNT | reserve < 200× payment USD | Scales the floor for larger payments |
| L3 STALE_TRADES | last trade > 1 hour ago | Stale price feed, don't trust it. CoinGecko omits the timestamp for very deep pools, so a missing timestamp only counts as stale when reserve < $1M |
| L4 BONDING_CURVE | launchpad not completed | Bonding-curve tokens can't be reliably swapped |
| L5 HIGH_PRICE_IMPACT | Jupiter impact > 1% | The shopper would lose too much to slippage |
| L6 RATE_MISMATCH | effective cost > 3% over CoinGecko price | Catches manipulated or broken pools |

All thresholds are in `src/config/liquidity.ts` and are unit-tested at their boundaries.

---

## How Solana is used

**One atomic transaction** contains the Jupiter swap (token → USDC into the shopper's ATA) and an exact `transferChecked` from the shopper's USDC ATA to the USDC ATA of the payment's PAJ offramp order address (created idempotently in the same transaction if it doesn't exist yet). If the swap fails, the transfer doesn't happen. If the transfer amount is wrong, the whole transaction reverts.

**Scan to pay, no wallet connection.** Checkout uses a [Solana Pay transaction request](https://docs.solanapay.com/spec#specification-transaction-request). The page never touches the wallet; the wallet talks to our server directly.

The flow:
1. The shopper picks a token. The page shows `solana:<https://…/api/solana-pay/<paymentId>?token=<mint>>` as a QR (desktop) and an "Open in wallet" deep link (phone)
2. The wallet `GET`s the link and shows the merchant name and icon
3. The wallet `POST`s `{ "account": "<shopper pubkey>" }`. The server checks the shopper's balance, calls Jupiter `/build`, adds `setComputeUnitLimit`, the USDC `transferChecked` to the merchant, a fresh Solana Pay reference key and a memo, runs `inspectTx()` and simulates it (merchant ATA delta must equal the target), then returns the unsigned tx (fee payer = the shopper) and a one-line message. If anything fails (not enough balance, thin liquidity, no route), the wallet shows our message and nothing is built
4. The shopper approves once in their wallet; the wallet submits the transaction itself
5. The page polls `/api/payments/[id]/status` every 2 s. The server finds the tx with `getSignaturesForAddress(reference)`
6. `verifyPayment()` reads the confirmed transaction and checks `meta.err === null`, merchant delta ≥ target (exact for direct USDC), reference key present, memo matches. Only then is the payment marked confirmed and the receipt shown

Re-scans are safe: the same wallet and token with a live quote get the same transaction back; a new token or wallet replaces the quote, and the replaced quote's reference keeps being watched so a late landing is still credited; a scan after a payment has landed is refused.

**A payment is never shown as "paid" until `verifyPayment()` returns `ok: true` from a confirmed on-chain transaction.**

---

## Project structure

```
src/
  config/          env.ts, constants.ts, liquidity.ts, programs.ts, tokens.ts
  lib/
    money/         fiat.ts, units.ts, format.ts        (pure, 100% tested)
    coingecko/     client.ts, schemas.ts, cache.ts, ratelimit.ts
    jupiter/       client.ts, schemas.ts
    solana/        rpc.ts, balances.ts, buildPaymentTx.ts, inspectTx.ts, verify.ts
    payouts/       paj.ts (PAJ Cash v2 client), service.ts (one offramp order per payment)
    merchants/     accounts, email sign-in, sessions, bank
    liquidity/     rules.ts                             (pure, 100% tested)
    payments/      stateMachine.ts (pure), service.ts (incl. transactionRequest, detectByReference), store/
    solanaPay/     messages.ts (CORS, wallet error messages, solana: URL; pure)
    checkout/      flow.ts (checkout view state; pure)
    security/      rateLimit.ts, headers.ts
  components/      AppShell, Attribution, TokenLogo, merchant/
  app/
    merchant/      Sign-up, bank, dashboard, new payment (signed-in merchant only)
    p/[slug]/      Shop's static QR page
    pay/[id]/      Checkout page
    pay/[id]/receipt/  Receipt
    api/           REST endpoints; api/solana-pay/[paymentId] is the wallet-facing transaction request
```

---

## Security notes

- All API keys (`COINGECKO_API_KEY`, `JUPITER_API_KEY`, `SOLANA_RPC_URL`, `PAJ_*`, `RESEND_API_KEY`, `UPSTASH_*`) are server-only. Never in `NEXT_PUBLIC_*`.
- The server never holds a private key and never signs for anyone.
- No wallet connection: the page never asks for wallet access, and the shopper approves exactly one transaction in their own wallet. Every transaction passes `inspectTx()` before it is handed to the wallet. It checks the recipient, amount, programs, memo, and reference — any deviation throws `UNSAFE_TX`. After it lands, `verifyPayment()` re-checks the result on chain.
- The browser only calls `/api/*`. It never talks to CoinGecko, Jupiter, or the RPC directly (CSP `connect-src 'self'`).
- `inspectTx()` is a fail-closed allowlist: one signer (the shopper), known programs only, System program limited to the shopper wrapping their own SOL, no Approve/SetAuthority/Burn/plain Transfer, exactly one USDC transfer to the merchant for the exact amount, one memo, and a capped compute-unit price.
- Browser POSTs reject foreign `Origin`s. The one exception is `/api/solana-pay/*`, which wallets call cross-origin (open CORS, no cookies, strict input checks, per-IP and per-payment rate limits). Every API route is rate limited. `POST /api/payments` only works for the signed-in merchant (session cookie, stored in Redis); sign-in codes are compared in constant time. The PAJ webhook checks an HMAC-SHA256 signature and a 5-minute timestamp window.
- Full audit with findings and what is still open: [`docs/audit.md`](docs/audit.md).

---

## Tests

```bash
pnpm test          # unit + integration, 269 tests, no keys or network needed
pnpm test:coverage # 100% on the pure modules (money, liquidity rules, state machine, checkout flow, Solana Pay messages)
pnpm typecheck && pnpm lint
pnpm secrets       # secret scan of tracked files
pnpm build && bash scripts/check-bundle-secrets.sh   # no secrets in the client bundle
DRYRUN_SHOPPER=<pubkey> pnpm dryrun 15000 ngn        # live mainnet, simulate only (needs keys)
DRYRUN_SHOPPER=<pubkey> pnpm dryrun:scan <url> <id>  # wallet side of the transaction request, simulate only
```

The integration tests (`tests/integration`) run the real service and route handlers against mocked CoinGecko, Jupiter and PAJ (MSW) and a fake RPC. Test fakes live only in `tests/`. Playwright E2E tests are not written yet (`pnpm test:e2e` is a placeholder).

---

## Limits and known issues

- Mainnet only. No refunds.
- Needs a CoinGecko API key with on-chain endpoint access and a Jupiter key. (The checkout no longer calls the wallet-balances endpoint; check your plan covers the endpoints in the table above.)
- The shopper needs a wallet app that supports Solana Pay transaction requests (for example Phantom or Solflare; confirm with a real scan before launch). Real scans need the app on a public https URL.
- The amount shown before scanning is an estimate from CoinGecko prices; the exact amount is fixed when the wallet scans and is shown in the wallet before approval.
- The per-IP rate limiter is in-process (best-effort on serverless); sign-in code sends are limited through Redis.
- No real mainnet payment, and no real wallet scan, has gone through this build yet. The mainnet dry run and the manual smoke test are the owner's steps in `docs/human-steps.md`.

---

## Built with

- [Next.js 16](https://nextjs.org) · [Solana Kit](https://github.com/anza-xyz/solana-web3.js) · [Jupiter Swap V2](https://jup.ag) · [CoinGecko API](https://www.coingecko.com/en/api) · [Upstash Redis](https://upstash.com)

Built from 1 Dec 2026. Entry by [@bioduncrypt_](https://x.com/bioduncrypt_).
