# Jupiter Swap API V2 + Solana reference (verified 2026-12-01)

Sources: https://developers.jup.ag/docs/llms.txt · API reference pages `/docs/api-reference/swap/order.md`,
`/build.md`, `/execute.md` · `/docs/swap/build/index.md` · `/docs/swap/build/common-instructions.md` ·
`/docs/swap/advanced/reduce-transaction-size.md` · `/docs/portal/rate-limits.md` · `/docs/transaction/submit.md`.

## 0. Which Jupiter API
- **Ultra Swap API is "no longer actively maintained and has been superseded by Swap V2".** Don't use `/ultra/*`.
- Swap V2 base: `https://api.jup.ag/swap/v2`. Auth header `x-api-key: <JUPITER_API_KEY>` (from https://developers.jup.ag/portal).
- `/order` + `/execute`: managed (all routers compete: Metis, JupiterZ RFQ, Dflow, OKX). **The transaction can't be modified**,
  because `/execute` validates it. Jupiter platform fee applies.
- **`/build`** (our choice): Metis router only, returns raw instructions, **no Jupiter swap fee**, and you send through your
  own RPC (or `tx.jup.ag` with a ≥ 0.001 SOL tip, which we don't use). `/build` transactions can't use `/execute`.
- Rate limits (per organisation, 60 s sliding window): Keyless 0.5 RPS · Free 1 RPS · Developer 10 · Launch 50 · Pro 150.
  `/execute` has its own bucket. A 429 includes `x-ratelimit-remaining`, `x-ratelimit-current`, `x-ratelimit-reset`.
  Observed 1 Dec 2026: a keyless `/build` from a shared IP returned `429 {"code":429,"message":"[API Gateway] Too many requests"}`,
  so **get a Free key**. At 1 RPS, serialize Jupiter calls through a queue and never call it from list views. Only call on "Pay with X".

## 1. `GET /swap/v2/build`
Required: `inputMint`, `outputMint`, `amount` (string, **input** base units), `taker`.
Optional used: `slippageBps` (int, default 50, or `"rtse"`), `maxBytes` (1–1232, v0 only, **experimental**, counts only the bare
swap), `wrapAndUnwrapSol` (default true). Others available: `mode=fast` (beta), `dexes`/`excludeDexes` (mutually exclusive,
case-sensitive labels), `maxAccounts` (default 64), `platformFeeBps`+`feeAccount`, `payer`, `destinationTokenAccount`,
`nativeDestinationAccount`, `blockhashSlotsToExpiry` (1–300, default 150), `tipAmount`, `forJitoBundle`,
`computeUnitPricePercentile` (`medium`/`high`/`veryHigh` or 0–10000), `transactionVersion` (`"0"` default | `"1"`).
**Stay on v0.** v1 needs wallet support that isn't universal yet.

Response 200: `inputMint, outputMint, inAmount, outAmount, otherAmountThreshold` (min out after slippage), `swapMode, slippageBps,
priceImpactPct` (**decimal ratio string**, "0.001" = 0.1%), `routePlan[] { swapInfo { ammKey, label, inputMint, outputMint, inAmount,
outAmount }, percent, bps, usdValue? }`, `computeBudgetInstructions[]` (CU **price** only, no limit), `setupInstructions[]`,
`swapInstruction`, `cleanupInstruction | null`, `otherInstructions[]`, `tipInstruction | null`, `addressesByLookupTableAddress
{ [alt]: string[] } | null`, `transactionVersion`, `computeUnitPrice?` (v1 only), `blockhashWithMetadata { blockhash: number[] (bytes),
lastValidBlockHeight: number, fetchedAt { secs_since_epoch, nanos_since_epoch } }`.
Instruction shape: `{ programId: string, accounts: { pubkey, isSigner, isWritable }[], data: base64 string }`.
Errors: 400 `{ error }`. **"No routes found"** = no liquidity **or** `maxBytes` too small, so retry without `maxBytes` to tell them apart.

## 2. `/order` (fallback reference only)
`GET /swap/v2/order` with `inputMint, outputMint, amount, taker` and optional **`receiver`** (wallet, must differ from taker. For
non-SOL output, tokens go to the receiver's ATA, created if missing. Disables Dflow/OKX), `swapMode` (**only `ExactIn`**), `slippageBps`,
`payer`, `priorityFeeLamports`, `excludeRouters`, `excludeDexes`, `maxSupportedTransactionVersion`.
Response adds `inUsdValue, outUsdValue, priceImpact` (**percentage points**, -0.1 = -0.1%), `router, transaction (base64 | null | "")`,
`requestId, lastValidBlockHeight, gasless, errorCode/errorMessage` (aggregator: 1 insufficient funds, 2 insufficient SOL for gas,
3 below gasless minimum; JupiterZ: 1 insufficient balance, 2 missing ATA, 3 couldn't build).
`POST /swap/v2/execute { signedTransaction, requestId }` gives `{ status: "Success"|"Failed", signature, slot, error, code, totalInputAmount,
totalOutputAmount, inputAmountResult, outputAmountResult, swapEvents[] }`. Codes: -1 missing cached order, -2 invalid signed tx,
-3 invalid message bytes, -1000 failed to land, -1001 unknown, -1002 invalid tx, -1003 not fully signed, -1004 invalid block height,
-1005 expired before landing; RFQ -2000…-2004.
Use `/order` + `receiver=merchant` only if `/build` is unavailable. You lose the exact-amount transfer, reference and memo (the
merchant gets ≥ target, any surplus to the merchant), and verification must then rely on the signature + merchant delta.

## 3. Assembling the transaction (Plan A)
Order (Jupiter "Common Instructions"): compute budget, setup, **your pre-swap**, swap, **your post-swap**, cleanup.
Ours: `[setComputeUnitLimit, ...computeBudgetInstructions, ...setupInstructions, createAssociatedTokenIdempotent(shopper USDC),
swapInstruction, transferChecked(→ merchant USDC ATA, exact target, + reference READONLY), cleanupInstruction?, ...otherInstructions, memo]`.
Typechecked code: `code/buildPaymentTx.ts`.
- CU limit: simulate with 1,400,000 first, then `min(ceil(unitsConsumed × 1.2), 1_400_000)` (Jupiter's own guidance).
- Size limit 1232 bytes (v0). Start `maxBytes=900`. If the final size is over, lower `maxBytes` by the overflow and rebuild.
- Blockhash: from `blockhashWithMetadata` (bytes, base58-encoded with `getBase58Decoder().decode(...)`) **or** your own
  `getLatestBlockhash`. Store `lastValidBlockHeight` either way.
- wSOL: with `wrapAndUnwrapSol=true` Jupiter's setup wraps native SOL and its cleanup closes the temp wSOL account back to the taker.
  Don't add your own wrap.
- Merchant USDC ATA **must already exist** (Phase 0). We don't create it at the shopper's expense. If it's missing, the payment
  creation endpoint returns `MERCHANT_NOT_READY`.

## 4. Simulation, send, confirm (kit)
Typechecked code: `code/simulateAndSubmit.ts`.
- Pre-sign: `simulateTransaction(wire, { encoding:"base64", sigVerify:false, replaceRecentBlockhash:true, commitment:"confirmed",
  accounts:{ encoding:"base64", addresses:[merchantUsdcAta] } })`. kit's types make `sigVerify:true` and `replaceRecentBlockhash:true`
  mutually exclusive. Decode `accounts[0].data[0]` with `getTokenDecoder()` and assert `amount − pre === target`.
- Post-sign: the same with `sigVerify:true, replaceRecentBlockhash:false`.
- Send: `sendTransaction(wire, { encoding:"base64", skipPreflight:false (first) / true (rebroadcast), maxRetries:0n, preflightCommitment:"confirmed" })`.
- Confirm: poll `getSignatureStatuses([sig])` from the status endpoint. A transaction is **dropped** only when the status is null **and**
  `getBlockHeight() > lastValidBlockHeight`.

## 5. Verification (kit, `jsonParsed`)
Typechecked code: `code/verify.ts`. With `encoding:"jsonParsed"`, `transaction.message.accountKeys[]` already includes
lookup-table addresses (each has `source`). Token balance entries: `meta.preTokenBalances/postTokenBalances[] { accountIndex, mint, owner,
programId, uiTokenAmount { amount (string base units), decimals, uiAmountString } }`. A missing pre entry means the account was created in
this tx (pre = 0). The memo instruction parses as `{ program:"spl-memo", parsed:"<memo string>" }`.

## 6. Signing in the browser
Wallet adapter `useWallet().signTransaction(VersionedTransaction)`. We **don't** use `signAndSendTransaction`: the server must see the
signed bytes to check the message hash, simulate, send and track. Some wallets may append instructions in sign-and-send flows. If the
message hash differs after `signTransaction`, reject with `WALLET_MODIFIED_TX` (see the runbook).

## 7. Constants
USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 dp, classic Token, checked via mainnet RPC) · wSOL
`So11111111111111111111111111111111111111112` · Devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6 dp, checked via devnet
RPC) · Jupiter program: **read from a live `swapInstruction.programId` and pin it** (expected `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4`).
Jupiter swaps are **mainnet only**. There's no devnet or localnet route.

## 8. Solana Pay notes (why we're "Solana Pay–style")
The listing describes "a Solana Pay checkout". We follow the Solana Pay **reference** convention (a unique read-only, non-signer account on
the transfer instruction, found later with `getSignaturesForAddress`) and a memo. A full Solana Pay **transaction request** QR flow
(`solana:<https link>` → wallet `GET` gives `{label, icon}`, `POST {account}` gives `{transaction, message?}`) is a stretch goal only. If
added, the endpoint must take the token choice in its URL, return a transaction whose fee payer is `account`, and keep every rule here
(inspect, simulate, verify). Spec: https://solana.com/developers/docs/tools/solana-pay/specification/version1-1
