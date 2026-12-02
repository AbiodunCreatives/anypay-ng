# Demo script, README template, submission drafts

## 1. Three-minute demo (write to `docs/demo-script.md`; Abiodun records it)
Record at 1080p, browser at 100% zoom, Phantom on **mainnet**, a small amount (₦1,500 to ₦15,000). No keys on screen.

| Time | Screen | Voice-over (approx.) |
|---|---|---|
| 0:00–0:15 | Title card: name + one-liner | "Merchants in Lagos price in naira. Their customers hold SOL, USDC and memecoins. AnyPay lets them pay with any liquid Solana token, and the merchant gets exact USDC." |
| 0:15–0:35 | `/merchant/new` → ₦15,000 → link + QR | "The merchant types a price in naira. CoinGecko's live USDC-to-naira rate turns it into an exact USDC amount, locked for 10 minutes." |
| 0:35–1:05 | Open the link → connect Phantom → token list | "The shopper connects. CoinGecko's onchain data lists what they hold, with prices and pool liquidity. SOL and USDC can pay. This memecoin can't: its pools hold about five thousand dollars, so we stop it in plain words." (hover nothing, the reason is inline) |
| 1:05–1:40 | Pick SOL → review → approve in Phantom | "We get a Jupiter route, check the price impact is under 1% and within 3% of CoinGecko's price, and simulate the payment before the wallet even opens. One signature does the swap and the payment together." |
| 1:40–2:10 | Status → Paid ✓ → receipt → Solscan | "It's only marked paid after we read the confirmed transaction on Solana and prove the merchant's USDC went up by exactly 11.00. Here's the transaction: swap, transfer, memo." |
| 2:10–2:35 | Show a failed attempt (pre-recorded run 3 or a quote expiry) | "If anything fails, like an expired quote or a failed swap, it never looks paid. The shopper sees what happened and can retry." |
| 2:35–2:55 | README: How CoinGecko API is used / How Solana is used | "CoinGecko drives the rate, discovery, prices and the liquidity gate. Solana does the payment and the proof. Run it yourself from the README." |
| 2:55–3:00 | End card: repo URL, @bioduncrypt_, "Data by CoinGecko API" | — |

## 2. README template (write to `README.md`)
```
# AnyPay NG: pay in naira with any Solana token
One-liner. Live demo: <url>. Demo video: <url>. Built solo by @bioduncrypt_ for Long Tail (CoinGecko API x Superteam), Consumer Apps.
Built from scratch during the hackathon (from 1 Dec 2026).

![checkout](docs/screenshots/01-checkout.png) ![tokens](docs/screenshots/02-tokens.png) ![paid](docs/screenshots/03-paid.png)

## What it does   (3 bullets: merchant prices in NGN, shopper pays with any liquid token, merchant gets exact USDC, proven on chain)
## Try it in 2 minutes (fixture mode, no keys)   pnpm i && cp .env.example .env.local && PAYMENTS_MODE=fixture pnpm dev
## Run it live (mainnet)   prerequisites, the 6 env vars, merchant USDC account note, pnpm dev, pnpm dryrun
## How CoinGecko API is used
| Feature | Endpoint | Why |
| fiat → USDC amount | /simple/price (usd-coin vs ngn…) | ... |
| supported currencies | /simple/supported_vs_currencies | ... |
| what's in your wallet | /onchain/wallets/{address}/balances | ... |
| liquidity + launch status | /onchain/networks/solana/tokens/multi/{addresses} | ... |
| fresh price at quote time | /onchain/simple/networks/solana/token_price/{addresses} | ... |
| token safety | /onchain/networks/solana/tokens/{address}/info | ... |
Liquidity rule: (copy the thresholds and the "why" from SKILL §4.2). Attribution: Data by CoinGecko API.
## How Solana is used
Wallet connect (Wallet Standard), one v0 transaction = Jupiter swap + SPL transferChecked to the merchant with a Solana Pay-style
reference key + memo, simulation before signing, on-chain verification of the merchant's USDC balance change. Mainnet. Devnet only for direct USDC.
## Architecture   (diagram from SKILL §2.1 + state machine table)
## Security   (no keys client-side, inspectTx allowlist, simulation, message-hash check, never-paid-without-proof)
## Tests   pnpm test · pnpm test:int · pnpm localnet · pnpm test:e2e · pnpm dryrun
## Limits / known issues   mainnet-only swaps, one demo merchant, no refunds, wallet compatibility notes
## License   MIT
```

## 3. Earn submission drafts (write to `docs/submission.md`. The agent never submits)
- **Public GitHub repository:** `https://github.com/AbiodunCreatives/<repo>`
- **Demo video:** `<YouTube/Loom/X link, ≤ 3 min, public by link>`
- **Live app:** `<vercel url>`
- **Project name and one-line pitch:** "AnyPay NG: merchants price in naira, shoppers pay with any liquid Solana token, and the merchant
  gets the exact USDC, verified on chain."
- **What role does Coingecko API play in your project?** "CoinGecko is the pricing and safety engine. /simple/price (usd-coin vs NGN and
  other fiats) turns the merchant's price into an exact USDC amount. Onchain wallet balances find what the shopper holds. tokens/multi and
  onchain token_price give live prices, total pool reserves and launch status, which drive a hard liquidity gate (reserve ≥ $50k and ≥ 200×
  the payment, traded in the last hour, not on a bonding curve). Token info flags honeypots. At quote time we also compare the swap's
  effective price to CoinGecko's and stop if it's more than 3% worse. Without CoinGecko the app can't price, list or approve a token."
- **How does your project use Solana?** "The shopper connects a Solana wallet and signs one v0 transaction that swaps their token to USDC via
  Jupiter and transfers the exact USDC to the merchant, with a Solana Pay-style reference key and a memo. We simulate before signing, and
  mark a payment paid only after reading the confirmed transaction and proving the merchant's USDC account increased by the exact amount."
- **Team members' X handles:** `@bioduncrypt_`
- **Feedback on building with Coingecko API (optional):** fill in from real experience (e.g. the wallet balances native-SOL representation,
  batch limits, freshness fields).
Human steps: record the video, make the repo public, deploy, paste these answers into the Consumer Apps listing form before
**15 Dec 2026 23:59 UTC (00:59 WAT 16 Dec)**.

## 4. Screenshots (2–4, `docs/screenshots/`)
1. Checkout with the NGN price, USDC amount and attribution. 2. Token list with Can pay / Can't pay. 3. Paid receipt with the Solscan link.
4. (optional) Solscan transaction showing the swap + transfer + memo. Capture via Playwright (`page.screenshot`) from a real mainnet run
or label fixture-mode shots "demo data".
