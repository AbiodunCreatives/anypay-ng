# 3-minute demo script

Abiodun records this. Target 2:50 to 3:00, never over 3:00. 1080p, browser at 100% zoom, Phantom on **mainnet**, small amounts (₦1,500 to ₦15,000).
**Keep off screen:** `.env`, terminal with keys, CoinGecko/Jupiter/RPC dashboards, seed phrases. Use a fresh shopper wallet, not your main one.

## Before recording (rehearse the whole thing once)

1. `.env.local` filled, `pnpm dryrun 15000 ngn` passes, app deployed or `pnpm dev` running.
2. Merchant wallet has a USDC account (0.01 USDC sent once).
3. Shopper wallet holds a little SOL, a little USDC, and **one token that is genuinely thin and priced on CoinGecko**. Check it in the token list first: it must show "Can't pay" with a reason. (SORACAT graduated and no longer prices, so don't use it.)
4. Pre-record one failed or expired attempt (let a quote lapse, then submit) so you can cut to it.
5. Write down the real numbers from the rehearsal (naira price, USDC amount, the thin token's pool size) and say those, not the ones in this script.

## Script

| Time | Screen | Voice-over |
|---|---|---|
| 0:00 to 0:15 | Title card: "AnyPay NG" + one line | "Merchants in Lagos price in naira. Their customers hold SOL, USDC and memecoins. AnyPay lets them pay with any liquid Solana token, and the merchant gets exact USDC." |
| 0:15 to 0:35 | `/merchant/new`: enter ₦15,000, create, show link and QR | "The merchant types a price in naira. CoinGecko's live USDC to naira rate turns it into an exact USDC amount, locked for the life of the link." |
| 0:35 to 1:05 | Open the link, connect Phantom, token list | "The shopper connects. CoinGecko's on-chain data lists what they hold, with prices and pool liquidity. SOL and USDC can pay. This token can't: its pool holds only `<real pool size>`, so we stop it, in plain words." |
| 1:05 to 1:40 | Pick SOL, review screen, approve in Phantom | "We get a Jupiter route and check the price impact is under 1% and within 3% of CoinGecko's price. The transaction is checked and simulated before the wallet even opens. One signature does the swap and the payment together." |
| 1:40 to 2:10 | Status goes to Paid, receipt, open Solscan | "It's only marked paid after we read the confirmed transaction on Solana and prove the merchant's USDC went up by exactly `<real USDC amount>`. Here is the transaction: swap, transfer, memo." |
| 2:10 to 2:35 | Cut to the pre-recorded failed or expired attempt | "If anything fails, like an expired quote or a failed swap, it never looks paid. The shopper sees what happened and can retry." |
| 2:35 to 2:55 | README: "How CoinGecko API is used", "How Solana is used" | "CoinGecko drives the rate, discovery, prices and the liquidity gate. Solana does the payment and the proof. You can run it yourself from the README." |
| 2:55 to 3:00 | End card: repo URL, @bioduncrypt_, "Data by CoinGecko API" | (silence or one short line) |

## Rules

- Say only numbers you saw on screen in the rehearsal. No claims about users, volume or partnerships.
- Don't say "safe" or "guaranteed". Say "checked", "simulated" and "verified on chain".
- Don't imply CoinGecko endorses the project.
- Upload as public or unlisted-by-link, then open it in a private window to confirm it plays without login.
