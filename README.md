# AnyPay — Pay with any Solana token

**Merchants price in naira. Shoppers pay with any liquid Solana token. The merchant receives the exact USDC amount.**

Built for the **Long Tail — CoinGecko API × Superteam Consumer Apps** hackathon.
Live demo: _[deploy URL here]_

---

## Screenshots

| Landing | Checkout | Receipt |
|---|---|---|
| ![Landing](docs/screenshots/after-landing-mobile.png) | ![Checkout](docs/screenshots/after-checkout.png) | ![Receipt](docs/screenshots/after-receipt.png) |

_Rendered headlessly with demo data (`node scripts/screenshots.mjs`). Replace with real-run screenshots of the token list and review step before submitting._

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

CoinGecko drives three things:

**1. Fiat → USDC rate**
`GET /simple/price?ids=usd-coin&vs_currencies=ngn` gives the NGN/USDC rate. The USDC target is `ceil(fiatAmount / fiatPerUsdc)` — always rounded up so the merchant is never short-changed. The rate is cached 60 s and rejected if it's older than 10 minutes.

**2. Token discovery and display**
`GET /onchain/wallets/{wallet}/balances?networks=solana` returns every token the shopper holds with live USD prices and pool reserves. Balances are cross-checked against the RPC (`getTokenAccountsByOwner`).

**3. Liquidity gate — which tokens are safe to swap**
`GET /onchain/networks/solana/tokens/multi/{mints}` returns `total_reserve_in_usd`, `last_trade_timestamp` and `launchpad_details` for each token. These power the hard-stop rules that protect shoppers from thin or manipulated pools.

**Attribution:** Every screen showing a CoinGecko-derived figure includes "Data by CoinGecko API" linked to `https://www.coingecko.com/en/api`.

### Liquidity thresholds and why

| Rule | Threshold | Reason |
|---|---|---|
| L0 NO_PRICE | — | Can't price without data |
| L1 THIN_LIQUIDITY | reserve < $50,000 | At $50k reserve (~$25k per side), a $100 swap moves the price ~0.4%, inside the 1% impact budget |
| L2 THIN_FOR_AMOUNT | reserve < 200× payment USD | Scales the floor for larger payments |
| L3 STALE_TRADES | last trade > 1 hour ago | Stale price feed, don't trust it |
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

---

## Built with

- [Next.js 16](https://nextjs.org) · [Solana Kit](https://github.com/anza-xyz/solana-web3.js) · [Jupiter Swap V2](https://jup.ag) · [CoinGecko API](https://www.coingecko.com/en/api) · [Upstash Redis](https://upstash.com)

Built from 1 Dec 2026. Entry by [@bioduncrypt_](https://x.com/bioduncrypt_).
