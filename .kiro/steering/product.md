---
inclusion: always
---
# Product: Pay-with-any-token checkout

Working name: **AnyPay NG** (rename freely. Don't use "Dantown" or any CoinGecko, Jupiter or Solana
trademark in the product name.)

## One-line pitch
Merchants price in naira. Shoppers pay with any liquid Solana token. The merchant gets the exact
USDC. CoinGecko data sets the rate and blocks tokens too thin to pay.

## Users
- **Shopper**: new to crypto, holds a mix of SOL, USDC and a few memecoins in Phantom, Solflare or
  Backpack. Wants to pay a ₦15,000 bill without working out exchange rates.
- **Demo merchant**: one shop configured by env vars (name, Solana wallet, default currency). It makes
  a payment link and sees whether it was paid.

## Screens (and only these)
1. `/merchant/new`: amount + currency, then "Create payment link". Protected by a simple
   `MERCHANT_ADMIN_TOKEN` (env) so strangers can't spam links. Shows the link and a QR code.
2. `/pay/[paymentId]`: the checkout. Price in fiat, its USDC equivalent, connect wallet, token list
   with Go / Stop badges, "Pay with X" button, live status, receipt.
3. `/pay/[paymentId]/receipt`: proof of payment: amounts, token used, Solscan link, timestamp.

## Plain-language rules for UI copy
- Say "Pay ₦15,000 with SOL", not "Swap SOL→USDC via route".
- Always show three numbers: what the shopper pays (token amount), what the merchant gets (USDC),
  and the rate source ("Data by CoinGecko API").
- Stop reasons are one sentence a newcomer understands, plus "Try SOL or USDC instead."
- Never show "Success" or "Paid" before on-chain verification. Use "Processing…" with a spinner.

## Out of scope
Accounts, refunds, a full dashboard, bank rails, multiple merchants, custody, fiat off-ramp,
subscriptions, invoices with line items, email receipts.
