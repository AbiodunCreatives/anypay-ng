# Design: Pay-with-any-token checkout

The full design lives in `.kiro/skills/pay-any-token-checkout/SKILL.md`:
- Architecture and data flow: §2.1–2.2
- State machine: §2.3 · Data model: §2.4 · Idempotency: §2.5 · Expiry: §2.6 · Money: §2.7 · Slippage: §2.8
- CoinGecko usage: §3 + `references/coingecko-api.md`
- Liquidity rule: §4.2
- Transaction build, inspect, simulate: §5 + `references/jupiter-solana.md` + `references/code/*.ts`
- Submit and confirm: §6 · Verification: §7 · UI: §8 · Security: §9

## Sequence (happy path)
```
Shopper        Browser                 API (Next.js)                 CoinGecko        Jupiter        Solana RPC
  | open link    |  GET /payments/:id     |                               |                |               |
  | connect      |  GET /tokens?wallet    |-- wallet balances, multi ---->|                |               |
  |              |                        |-- getBalance / token accts -----------------------------------> |
  | pick SOL     |  POST /attempts        |-- token_price, info --------->|                |               |
  |              |                        |-- /swap/v2/build ------------------------------>|               |
  |              |                        |-- simulate (merchant delta) ------------------------------------>|
  | approve      |  signTransaction()     |                               |                |               |
  |              |  POST /submit          |-- hash check, simulate(sigVerify), send ------------------------>|
  |              |  GET /status (poll)    |-- getSignatureStatuses / getTransaction ------------------------->|
  | Paid ✓       |  receipt               |   verifyPayment() ok -> confirmed                                 |
```

## Decisions
- Jupiter `/build` over `/order`: we must add the exact-amount transfer, the reference and the memo in the same transaction. No Jupiter swap fee on `/build`.
- Output to the shopper's USDC ATA, then an exact transferChecked to the merchant (Plan A). Plan B (`destinationTokenAccount` = merchant ATA) only if the size forces it.
- Server builds, inspects, simulates, sends and verifies. The client only signs.
- Mainnet for swaps (Jupiter is mainnet-only). Devnet/localnet only for the direct-USDC path.
