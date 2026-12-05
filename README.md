# AnyPay — Pay with any Solana token

**Merchants price in naira. Shoppers pay with any liquid Solana token. The merchant receives the exact USDC amount.**

Built for the **Long Tail — CoinGecko API × Superteam Consumer Apps** hackathon (Consumer Apps track).
Built from scratch during the hackathon (from 1 Dec 2026), solo, by [@bioduncrypt_](https://x.com/bioduncrypt_).

Live demo: _[deploy URL here]_ · Demo video: _[video URL here]_

## What it does

- **The merchant prices in naira.** They type ₦15,000 at `/merchant/new`; CoinGecko's live USDC/NGN rate turns it into an exact USDC amount, locked for the life of the link.
- **The shopper pays with any liquid Solana token.** CoinGecko on-chain data lists what they hold and gates out thin, stale or bonding-curve tokens in plain words. Jupiter swaps the chosen token to USDC.
- **The merchant gets the exact USDC, proven on chain.** The swap and the payment are one transaction, and a payment is only marked paid after the confirmed transaction is read back and the merchant's USDC balance change is checked.

---

## Screenshots

| Landing | Checkout | Receipt |
|---|---|---|
| ![Landing](docs/screenshots/after-landing-mobile.png) | ![Checkout](docs/screenshots/after-checkout.png) | ![Receipt](docs/screenshots/after-receipt.png) |

_Rendered headlessly with demo data (`node scripts/screenshots.mjs`), not from a live payment. Replace with real-run screenshots of the token list and review step before submitting._

---

## Setup

### 1. Prerequisites

- Node.js 20+, pnpm 9+
- A [CoinGecko Analyst API key](https://www.coingecko.com/en/api) (claim from the hackathon Tally form)
- A [Jupiter API key](https://developers.jup.ag/portal) (Free tier)
- A keyed Solana mainnet RPC URL (Helius, QuickNode, Triton)
- A merchant Phantom wallet with a USDC token account (send 0.01 USDC once to create it)

### 2. Clone and install

```bash
git clone https://github.com/AbiodunCreatives/anypay-ng
cd anypay-ng
pnpm install
```

### 3. Configure

```bash
cp .env.example .env.local
# Fill in all 6 required values:
# COINGECKO_API_KEY, JUPITER_API_KEY, SOLANA_RPC_URL,
# MERCHANT_WALLET, MERCHANT_ADMIN_TOKEN, APP_ORIGIN
```

> **No fixture mode yet.** `PAYMENTS_MODE=fixture` exists in the env schema but is not implemented, so the app needs real keys to run. The test suite needs none (see Tests).

### 4. Run locally

```bash
pnpm dev
# Open http://localhost:3000
```

Create a payment link at `/merchant/new`, then share it with the shopper.

### 5. Dry run (no signing)

```bash
DRYRUN_SHOPPER=<your-public-key> pnpm dryrun 15000 ngn
# Hits real mainnet APIs, simulates the tx, prints all amounts. No wallet needed.
```

---

## How CoinGecko API is used

CoinGecko drives four things:

**1. Fiat → USDC rate**
`GET /simple/price?ids=usd-coin&vs_currencies=ngn` gives the NGN/USDC rate. The USDC target is `ceil(fiatAmount / fiatPerUsdc)` — always rounded up so the merchant is never short-changed. The rate is cached 60 s and rejected if it's older than 10 minutes.

**2. Token discovery and display**
`GET /onchain/wallets/{wallet}/balances?networks=solana` returns every token the shopper holds with live USD prices and pool reserves. Balances are cross-checked against the RPC (`getTokenAccountsByOwner`).

**3. Liquidity gate — which tokens are safe to swap**
`GET /onchain/networks/solana/tokens/multi/{mints}` returns `total_reserve_in_usd`, `last_trade_timestamp` and `launchpad_details` for each token. These power the hard-stop rules that protect shoppers from thin or manipulated pools.

**4. Fresh price at quote time**
`GET /onchain/simple/networks/solana/token_price/{mints}` gives the live USD price for the token the shopper picked. The swap's effective cost is compared against it (rule L6). `GET /simple/supported_vs_currencies` fills the merchant's currency list.

| Feature | CoinGecko endpoint |
|---|---|
| Fiat to USDC amount | `/simple/price` |
| Currency list | `/simple/supported_vs_currencies` |
| What the shopper holds | `/onchain/wallets/{address}/balances` |
| Liquidity and launch status | `/onchain/networks/solana/tokens/multi/{addresses}` |
| Fresh price at quote time | `/onchain/simple/networks/solana/token_price/{addresses}` |

The client also has `/onchain/networks/solana/tokens/{address}/info` and `/key` helpers, but the payment flow does not call them yet.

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

**One atomic transaction** contains the Jupiter swap (token → USDC into the shopper's ATA) and an exact `transferChecked` from the shopper's USDC ATA to the merchant's USDC ATA. If the swap fails, the transfer doesn't happen. If the transfer amount is wrong, the whole transaction reverts.

The flow:
1. Server calls Jupiter `/build` to get raw instructions
2. Server adds: `setComputeUnitLimit`, the USDC `transferChecked` to the merchant, a Solana Pay-style reference key (read-only account for reconciliation), and a memo
3. Server simulates: proves the merchant ATA delta equals the target **before** asking the shopper to sign
4. Shopper signs with `signTransaction` only (never `signAndSendTransaction`)
5. Server verifies the message hash hasn't changed, re-simulates with `sigVerify:true`, then sends
6. Browser polls `/api/payments/[id]/status` every 1.5 s
7. On confirmation, `verifyPayment()` reads the transaction from the RPC and checks: `meta.err === null`, merchant delta ≥ target, reference key present, memo matches. Only then is the payment marked confirmed.

**A payment is never shown as "paid" until `verifyPayment()` returns `ok: true` from a confirmed on-chain transaction.**

---

## Project structure

```
src/
  config/          env.ts, constants.ts, liquidity.ts, programs.ts
  lib/
    money/         fiat.ts, units.ts, format.ts        (pure, 100% tested)
    coingecko/     client.ts, schemas.ts, cache.ts, ratelimit.ts
    jupiter/       client.ts, schemas.ts
    solana/        rpc.ts, balances.ts, buildPaymentTx.ts, inspectTx.ts, verify.ts
    liquidity/     rules.ts                             (pure, 100% tested)
    payments/      stateMachine.ts (pure), service.ts, store/
    security/      rateLimit.ts, headers.ts
  components/      WalletProvider, NetworkBanner, Attribution, ...
  app/
    merchant/new/  Create payment link (admin only)
    pay/[id]/      Checkout page
    pay/[id]/receipt/  Receipt
    api/           REST endpoints
```

---

## Security notes

- All API keys (`COINGECKO_API_KEY`, `JUPITER_API_KEY`, `SOLANA_RPC_URL`) are server-only. Never in `NEXT_PUBLIC_*`.
- The server never holds a private key and never signs for anyone.
- Every transaction passes `inspectTx()` before the shopper is asked to sign, and again after. It checks the recipient, amount, programs, memo, and reference — any deviation throws `UNSAFE_TX`.
- The browser only calls `/api/*`. It never talks to CoinGecko, Jupiter, or the RPC directly.
- `inspectTx()` is a fail-closed allowlist: one signer (the shopper), known programs only, System program limited to the shopper wrapping their own SOL, no Approve/SetAuthority/Burn/plain Transfer, exactly one USDC transfer to the merchant for the exact amount, one memo, and a capped compute-unit price.
- Public POSTs reject foreign `Origin`s, every API route is rate limited, and the admin token is compared in constant time.
- Full audit with findings and what is still open: [`docs/audit.md`](docs/audit.md).

---

## Tests

```bash
pnpm test          # unit + integration, 189 tests, no keys or network needed
pnpm test:coverage # 100% on the pure modules (money, liquidity rules, state machine)
pnpm typecheck && pnpm lint
pnpm secrets       # secret scan of tracked files
pnpm build && bash scripts/check-bundle-secrets.sh   # no secrets in the client bundle
DRYRUN_SHOPPER=<pubkey> pnpm dryrun 15000 ngn        # live mainnet, simulate only (needs keys)
```

The integration tests (`tests/integration`) run the real service and route handlers against mocked CoinGecko and Jupiter and a fake RPC. Playwright E2E and localnet tests are not written yet (`pnpm test:e2e` and `pnpm localnet` are placeholders).

---

## Limits and known issues

- Mainnet only for swaps; devnet works for direct USDC only. One demo merchant per deployment. No refunds.
- Needs a CoinGecko Analyst key (the wallet balances endpoint is Analyst+) and a Jupiter key.
- The in-process rate limiter is best-effort on serverless; use the Upstash store for a deployed demo.
- No real mainnet payment has been signed through this build yet. The mainnet dry run and the manual smoke test are the owner's steps in `docs/human-steps.md`.

---

## Built with

- [Next.js 16](https://nextjs.org) · [Solana Kit](https://github.com/anza-xyz/solana-web3.js) · [Jupiter Swap V2](https://jup.ag) · [CoinGecko API](https://www.coingecko.com/en/api) · [Upstash Redis](https://upstash.com)

Built from 1 Dec 2026. Entry by [@bioduncrypt_](https://x.com/bioduncrypt_).
