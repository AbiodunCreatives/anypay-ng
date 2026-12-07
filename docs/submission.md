# Superteam Earn submission draft (Long Tail: Consumer Apps with CoinGecko data)

**Drafts only. Nothing has been submitted.** Abiodun pastes these into the listing form.
Listing: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/
**Deadline: 15 Dec 2026 23:59 UTC** (15 Dec 3:59 PM Pacific, 16 Dec 00:59 WAT).
**CoinGecko Analyst key claim: by 12 Dec 2026 23:59 UTC** (13 Dec 00:59 WAT). Do this first; the app can't run without it.

Replace every `<...>` before submitting. Don't submit with a placeholder left in.

## Form answers

**Track:** Consumer Apps (one track only)

**Public GitHub repository:** https://github.com/AbiodunCreatives/anypay-ng
(The repo is private today. Make it public first.)

**Demo video (3 minutes or less, public by link):** `<YouTube / Loom / X link>`

**Live app:** `<Vercel URL>`

**Project name and one-line pitch:**
AnyPay NG: merchants price in naira, shoppers pay with any liquid Solana token, and the merchant gets the exact USDC, verified on chain.

**What role does the CoinGecko API play in your project?**
CoinGecko is the pricing and safety engine, and the app can't price, list or approve a token without it.
- `/simple/price` (usd-coin vs NGN and other fiats) turns the merchant's naira price into an exact USDC amount, rounded up so the merchant is never short. The rate is rejected if it is stale.
- `/simple/supported_vs_currencies` fills the merchant's currency list.
- `/onchain/networks/solana/tokens/multi/{addresses}` gives each token on the checkout list (and any mint the shopper pastes) its price, total pool reserve, last trade time and launchpad status. These drive a hard liquidity gate: reserve of at least $50,000 and at least 200x the payment, traded within the last hour, and not on a bonding curve.
- `/onchain/simple/networks/solana/token_price/{addresses}` gives the live price at quote time. We compare the swap's effective cost with it and stop if it is more than 3% worse.
If CoinGecko is down or stale, checkout fails closed. "Data by CoinGecko API" is shown next to every CoinGecko figure.

**How does your project use Solana?**
The shopper never connects a wallet. Checkout is a Solana Pay transaction request: they pick a token and scan a QR (or tap "Open in wallet" on a phone). Their wallet sends only its public key to our server, which builds one v0 transaction that swaps their token to USDC through Jupiter and transfers the exact USDC amount to the merchant's USDC account, with a Solana Pay reference key and a memo. We check the transaction against an allowlist and simulate it before returning it to the wallet. The shopper approves once and the wallet submits it. We find it on chain by its reference key, and a payment is marked paid only after we read the confirmed transaction back and prove the merchant's USDC balance rose by the exact amount, with the reference and memo present.

**Team members' X handles:** @bioduncrypt_

**Feedback on building with the CoinGecko API (optional):**
Fill in from your own experience. Things the build actually ran into, if they match what you saw:
- The wallet balances endpoint needs the Analyst plan (we dropped it when checkout moved to scan-to-pay).
- `last_trade_timestamp` is missing for very deep pools like SOL/USDC, so a missing value can't mean "stale" for them.
- Graduated launchpad tokens can come back with no price.
- Batch limits on `tokens/multi` (50) and `token_price` (100) shaped the client.

## Pre-submit checks

- [ ] Repo public under AbiodunCreatives; README shows setup, "How CoinGecko API is used", "How Solana is used", 2 to 4 screenshots, `.env.example`.
- [ ] Screenshots come from real runs (or are labelled demo data / devnet).
- [ ] Demo is 3:00 or shorter, plays without a login, shows no `.env`, keys or dashboards.
- [ ] No Dantown branding anywhere. Personal entry.
- [ ] The CoinGecko key is not in the repo, the bundle or the video.
- [ ] README and this file have the real live URL and video URL.
