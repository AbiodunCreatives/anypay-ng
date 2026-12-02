# Debug runbook

First steps for every failure:
1. Find the attempt in the store and read `error.code`, `error.detail`, `signature`, `lastValidBlockHeight`.
2. Re-run the failing step in isolation: `pnpm dryrun -- --payment <id> --token <mint>` (simulate only).
3. Read the simulation `logs` and look for the **last** `Program … failed:` line and any `custom program error: 0x…`.
4. With a signature: `https://solscan.io/tx/<sig>` and `getTransaction` (jsonParsed), then check `meta.err`, `meta.logMessages`.
5. Add a failing test (fixture) before changing code. Log non-trivial fixes in `docs/decisions.md`.

| Symptom | Likely cause | Diagnose | Fix |
|---|---|---|---|
| CoinGecko **429** | Over 500/min, or a polling loop | Count calls per minute in logs. Check the cache hit rate. `GET /key` remaining | Fix the cache/single-flight. Token bucket at 400/min. Backoff. Never poll from the browser |
| CoinGecko **401 / 10002** | Key missing in env | `/api/health` (admin) | Set `COINGECKO_API_KEY` server-side. Restart |
| CoinGecko **10010** | Pro key on `api.coingecko.com` | Base URL in config | Use `https://pro-api.coingecko.com/api/v3` |
| CoinGecko **10005** | Plan doesn't include the endpoint (wallet balances) | Error body | Confirm the hackathon Analyst key is active. RPC discovery fallback kicks in |
| Token missing from the list | `value_usd_min` filter, or CG doesn't index it | Call wallet balances without filters. Compare with RPC token accounts | Show it with NO_PRICE. Don't hide it |
| **Empty pools / NO_PRICE** | New or delisted token, or a Token-2022 mint not indexed | `tokens/multi` result omits the address. `token_price` missing key | Expected: stop with NO_PRICE |
| `price_usd: null` | Unpriced token | Fixture | Treat as NO_PRICE |
| Jupiter **429** | Keyless or Free 1 RPS | Response headers `x-ratelimit-*` | Use the key. Serialize calls. Only quote on "Pay" |
| Jupiter **400 No routes found** | No liquidity **or** `maxBytes` too small | Retry without `maxBytes` | If it works without, lower our instruction size. Else NO_ROUTE |
| **Wrapped SOL vs SOL** confusion | Using native "SOL" as a mint. A leftover wSOL ATA | Input mint must be `So111…112`. Check the shopper's wSOL ATA balance | Let Jupiter wrap/unwrap (`wrapAndUnwrapSol=true`). Count an existing wSOL balance as SOL only if you also handle it explicitly |
| **ATA missing** (merchant) | Merchant never received USDC | `getAccountInfo(merchantUsdcAta)` null | Human step: send 0.01 USDC to the merchant once. Creation returns MERCHANT_NOT_READY |
| **ATA missing** (shopper USDC) | First-time USDC holder | Simulation log `AccountNotInitialized` / `InvalidAccountData` on transfer | We add `createAssociatedTokenIdempotent` before the swap. Check it's present and the shopper has ~0.0021 SOL for rent |
| **Blockhash expired** / `BlockhashNotFound` | Slow signing (> ~60–90 s), or a stale blockhash from `/build` | Compare `lastValidBlockHeight` vs `getBlockHeight()` | Quote TTL 30 s. Offer "Get a new quote". Never re-sign old bytes |
| **Simulation failed** `insufficient funds` / `0x1` | Not enough token or SOL | Log line `Error: insufficient funds`. Balances | NOT_ENOUGH_BALANCE / NEED_SOL_FOR_FEES copy. Check `FEE_RESERVE_LAMPORTS` |
| Simulation fails with **slippage** (e.g. Jupiter `0x1771` SlippageToleranceExceeded; confirm the code in logs) | Price moved between quote and simulation | Logs mention slippage/`otherAmountThreshold` | Re-quote (fresh sizing). If repeated, PRICE_MOVING. Don't raise slippage above 100 bps |
| Simulation OK but **merchant delta ≠ target** | Wrong ATA (wrong token program), wrong mint, Plan B mixed in | Print `merchantUsdcAta` derivation inputs | Derive with `TOKEN_PROGRAM_ADDRESS` (USDC is classic SPL). Check config |
| **Insufficient liquidity / HIGH_PRICE_IMPACT** | Thin pool | `priceImpactPct` from `/build` (decimal ratio!) | Expected stop. Make sure you aren't multiplying by 100 twice (`/order` uses percentage points) |
| `TX_TOO_LARGE` (> 1232 bytes) | Many route accounts plus our instructions | Serialized size in logs | Lower `maxBytes` by the overflow. Then Plan B. Never split the transaction |
| **RPC** errors (429, 403, timeouts) | Public RPC, or free-tier limits | RPC provider dashboard | Keyed RPC. Exponential backoff. One retry on reads. Never retry `sendTransaction` with new bytes |
| `getTransaction` returns null after confirmed | Read at a lower commitment, or the node lagging | Use `commitment:"confirmed"`, `maxSupportedTransactionVersion:0` | Keep polling up to 30 s. Status stays "Confirming…" |
| **Wallet not signing** / popup never shows | Popup blocked, wallet locked, wrong network, `signTransaction` undefined | Browser console. `wallet.adapter.name`. Wallet network setting | Copy: "Open your wallet and approve". Detect `signTransaction` support. Check the wallet is on mainnet |
| `WALLET_MODIFIED_TX` | Wallet added instructions or a priority fee before signing | Diff the decompiled instructions (dev only) | Don't accept modified messages. Try another wallet. Document it in the README "Known issues" |
| User approved but status stuck "Sending" | Send failed silently, or the browser closed | Attempt has `signedTxBase64` but no status. `getSignatureStatuses` | The status endpoint rebroadcasts until block height passes. Reconciliation via reference |
| Double payment risk | Two tabs, or retry before resolution | Two attempts in `submitted` | The lock plus a single in-flight attempt rule. Tests in smoke §A.2 |
| "Paid" shown wrongly | Any code path setting confirmed without `verifyPayment` | `grep -R "status: \"confirmed\"" src` | The only setter is in `payments/service.ts → onVerified()`. Add a test |
| Hydration / `Buffer is not defined` in the browser | web3.js in a server component, or a missing polyfill | Next build log | Keep wallet code in `"use client"` files. Use `Uint8Array` + `btoa`/`atob` helpers if Buffer is unavailable |
| Devnet swap attempts | Jupiter is mainnet-only | Cluster env | On devnet only the direct-USDC path is enabled. Others show "Swaps work on mainnet only" |
