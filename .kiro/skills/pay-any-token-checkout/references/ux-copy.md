# UX copy (plain language, newcomer-first)

`{fiat}` = formatted merchant price (e.g. ₦15,000). `{token}` = symbol. Keep every line to one sentence plus one next action.

## Token verdicts (list + review)
| Code | Badge | Line shown under the token |
|---|---|---|
| GO | Can pay | "Enough to cover {fiat}." |
| C1 LOW_SCORE | Careful | "This is a new or little-known token. It can pay, but double-check you're happy to spend it." |
| C2 UNVERIFIED | Careful | "This token isn't verified yet. It can still pay because its trading pools are deep enough." |
| C3 FREEZE_AUTH | Careful | "This token's creator can freeze accounts. Your payment is unaffected, but keep that in mind." |
| NO_PRICE | Can't pay | "We can't find a live price for {token}, so we can't pay with it safely. Try SOL or USDC instead." |
| THIN_LIQUIDITY | Can't pay | "There isn't enough money in {token}'s trading pools to swap it safely. Try SOL or USDC instead." |
| THIN_FOR_AMOUNT | Can't pay | "{token}'s trading pools are too small for a {fiat} payment. Try a smaller amount or another token." |
| STALE_TRADES | Can't pay | "Nobody has traded {token} in the last hour, so its price can't be trusted right now." |
| BONDING_CURVE | Can't pay | "{token} is still on its launch curve and can't be swapped reliably yet." |
| HONEYPOT | Can't pay | "{token} looks like it can't be sold, so we won't use it." |
| HIGH_PRICE_IMPACT | Can't pay | "Paying with {token} would move its price by more than 1%, so you'd lose too much. Try SOL or USDC." |
| RATE_MISMATCH | Can't pay | "The swap price for {token} is more than 3% worse than the market price, so we stopped it to protect you." |
| NO_ROUTE | Can't pay | "No exchange can swap {token} to USDC right now. Try SOL or USDC instead." |
| NOT_ENOUGH_BALANCE | Not enough | "You'd need about {needed} {token}, and you have {have}." |
| NEED_SOL_FOR_FEES | Add SOL | "You need about 0.01 SOL for network fees. Add a little SOL and try again." |
| PRICE_MOVING | Try again | "{token}'s price is moving fast. Tap to get a fresh quote." |

## Review step
- Title: "Pay {fiat} with {token}"
- Lines: "You pay ≈ {inAmount} {token}" · "{merchant} gets {usdc} USDC" · "Network fee ≈ {fee} SOL" ·
  "Any extra USDC stays in your wallet" · "Quote valid for {mm:ss}"
- Rate: "1 USDC = {fiatPerUsdc} · Data by CoinGecko API"
- Button: "Pay {fiat}". Secondary: "Choose another token"

## Status panel
| State | Copy |
|---|---|
| awaiting_signature | "Check your wallet and approve the payment." |
| submitted | "Sending your payment…" then after 2 s "Confirming on Solana… this usually takes a few seconds." |
| confirmed | "Paid ✓ {merchant} received {usdc} USDC." + "View on Solscan" |
| failed, not landed | "Your payment didn't go through, and nothing was taken. You can try again." |
| failed, landed with error | "Your payment didn't go through. Only a small network fee was used. You can try again." |
| failed, VERIFY_MISMATCH | "We couldn't confirm the merchant got the full amount. Please don't pay again. Reference {shortId}." |
| expired (quote) | "This quote ran out. Tap to get a fresh one." |
| expired (payment) | "This payment link has expired. Ask the merchant for a new one." |
| user rejected | "You cancelled in your wallet. Nothing was sent." |
| wallet disconnected | "Your wallet disconnected. Reconnect to continue. Nothing was sent." |
| WALLET_MODIFIED_TX | "Your wallet changed this payment, so we stopped it for your safety. Try again, or use another wallet." |
| service busy (429/5xx) | "Prices are busy right now. Try again in a few seconds." |
| ATTEMPT_IN_FLIGHT | "A payment is already being confirmed. Please wait." |
| already paid | "This payment is already complete." + receipt |

## Never say
"Success" before verification · "Swap" (say "pay with") · "slippage" (say "price buffer") · "ATA", "lamports", "blockhash", "RPC".
