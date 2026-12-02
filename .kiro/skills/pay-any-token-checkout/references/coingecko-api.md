# CoinGecko API reference for this project (verified 2026-12-01)

Sources (re-check with `scripts/verify-docs.sh`):
- OpenAPI: https://docs.coingecko.com/openapi-specs/pro-api.json (server `https://pro-api.coingecko.com/api/v3`)
- Index: https://docs.coingecko.com/llms.txt
- Errors: https://docs.coingecko.com/docs/errors-and-rate-limits.md
- Attribution: https://brand.coingecko.com/resources/attribution-guide

## Auth
- Header **`x-cg-pro-api-key: <key>`** (preferred) or query `x_cg_pro_api_key`. Use the header so keys never
  show up in URLs or logs.
- Pro keys must use `pro-api.coingecko.com`, or you get error 10010. Demo keys use `api.coingecko.com` (10011).
- Onchain endpoints reject keyless requests (401 "Requests without API key are not allowed").

## Plan limits (Analyst, from the pricing page and listing, 1 Dec 2026)
- 500 calls/min, 500,000 call credits/month, 1 request = 1 credit. Per key per IP.
- Hackathon access ends **31 Dec 2026**. Don't share or publish the key.
- Wallet balances is **Analyst, Lite, Pro, Enterprise only**. Below that you get error 10005 (Plan Restricted).
- Batch limits on Analyst+: `onchain/simple/.../token_price` up to **100** addresses; `tokens/multi` up to **50** addresses.

## Errors to handle
| HTTP / code | Meaning | Our handling |
|---|---|---|
| 400 / 10014 | invalid query parameter (`error_message` names it) | bug: log, 500 to client with `CG_BAD_REQUEST` |
| 401 / 10002 | missing key | config error, fail boot health check |
| 401 / 10010, 10011 | wrong key/base-URL pairing | config error |
| 403, 1020 | blocked (CDN firewall) | retry once, then `CG_UNAVAILABLE` |
| 408 | timeout | retry with backoff |
| 429 | rate limited | backoff 0.5/1/2 s + jitter, max 3; honour `Retry-After` if present |
| 10005 | plan restricted | wallet balances: fall back to RPC discovery |
| 500/503 | server error, check status.coingecko.com | retry, then `CG_UNAVAILABLE` |
| CORS error | browser call | never call from the browser |

Error body shape (observed live, keyless onchain call):
`{"status":{"timestamp":"...","error_code":401,"error_message":"..."}}`.

## Endpoints used

### 1. `GET /simple/supported_vs_currencies`
Response: `string[]` (lowercase codes). Live on 1 Dec 2026: 63 entries, including `ngn, eur, gbp, cad, aud, myr, php, usd`.
The list includes crypto codes (btc, eth…), so filter to the fiat allowlist `["ngn","eur","gbp","cad","aud","myr","php","usd"]`
**intersected** with the live list. Cache 24 h.

### 2. `GET /simple/price`
Params used: `ids=usd-coin`, `vs_currencies=<fiat>` (comma-separated allowed), `include_last_updated_at=true`, `precision=full`.
Response: `{ "usd-coin": { "<fiat>": number, "last_updated_at": number(unix s) } }`.
Live sample 1 Dec 2026 (keyless public endpoint): `{"usd-coin":{"usd":0.999564,"ngn":1363.32,"last_updated_at":1796153566}}`.
Use **`usd-coin` vs fiat** as "fiat per 1 USDC" because we settle in USDC, so this is the right rate (not USD).
Numbers come back as JSON numbers here. Convert with `new Decimal(String(n))`.
Freshness: reject if `now - last_updated_at > 600`. Cache 60 s.

### 3. `GET /onchain/wallets/{address}/balances`   (Analyst+)
Params: `networks=solana` (required), `sort=value_usd_desc`, `token_type` (`native` | `non_native`), `value_usd_min`,
`reserve_in_usd_min`, `page`, `per_page` (1–100, default 50).
Response `data.attributes`: `wallet_address, total_value_usd (string), total_holdings (int), networks[] {network, value_usd, holdings, last_updated_at}`,
`balances[] { network, address, token_type ("native"|"spl"|…), name, symbol, decimals, coingecko_coin_id, balance_raw (string, base units),
balance (string|null), price_usd (string|null), value_usd (string|null), h24_price_change_percentage, total_reserve_in_usd }`.
Notes: `balance` may be null, so use `balance_raw / 10^decimals`. `price_usd`/`value_usd` are null (not missing) when unpriced.
Different VM families (eth vs solana) must be separate calls.
**Unverified:** how Solana native SOL is represented (`address` value for `token_type: "native"`). Record it on day 1.
Tip: `reserve_in_usd_min=50000` filters out thin tokens server-side for a "Can pay" shortlist, but we still need
the thin ones to show **why** they can't pay, so call it without that filter.

### 4. `GET /onchain/networks/solana/tokens/multi/{addresses}`
Params: `include=top_pools`, `include_composition` (bool, requires include=top_pools), `include_inactive_source` (bool).
Response `data[]` → `attributes { address, name, symbol, decimals, image_url, coingecko_coin_id, total_supply, normalized_total_supply,
price_usd, fdv_usd, total_reserve_in_usd, volume_usd { h24 }, market_cap_usd|null, last_trade_timestamp (string unix s),
launchpad_details { graduation_percentage, completed, completed_at, migrated_destination_pool_address } }`,
`relationships.top_pools.data[] { id: "solana_<pool>", type: "pool" }`.
`included[]` pools → `attributes { address, name, reserve_in_usd?, base_token_liquidity_usd, quote_token_liquidity_usd, base_token_price_usd, quote_token_price_usd, price_change_percentage, transactions, volume_usd … }`.
`total_reserve_in_usd` = reserve of **this token only** across all its pools (docs note). Addresses not found are silently omitted.

Documented example (use for fixtures):
- WOJAK `8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump`: `total_reserve_in_usd ≈ 327436`, `launchpad_details.completed: true`.
- SORACAT `2g4LS3y2myPe6vj9wTvoBE1wKqxvhnZPoZA9QU9upump`: `price_usd "0.000006746080385"`, `total_reserve_in_usd ≈ 5234.6`,
  `volume_usd.h24 "0.0"`, `market_cap_usd null`, `launchpad_details { graduation_percentage: 2.16, completed: false }`,
  `last_trade_timestamp "1759502562"`. This is the canonical **thin token** for tests.

### 5. `GET /onchain/simple/networks/solana/token_price/{addresses}`
Params: `include_market_cap`, `mcap_fdv_fallback`, `include_24hr_vol`, `include_24hr_price_change`, `include_total_reserve_in_usd`,
`include_inactive_source` (all bool, default false).
Response `data.attributes`: `token_prices {addr: string}`, `market_cap_usd {addr}`, `h24_volume_usd {addr}`,
`h24_price_change_percentage {addr}`, `total_reserve_in_usd {addr}`, `last_trade_timestamp {addr}`. Prices are USD.
Use it at **quote time** for the selected token (fresh, single call) and in the RPC-fallback discovery.

### 6. `GET /onchain/networks/solana/tokens/{address}/info`
Response `data.attributes`: `address, name, symbol, decimals, image_url, image{thumb,small,large}, coingecko_coin_id, websites[],
gt_score (number), gt_score_details {pool, transaction, creation, info, holders}, gt_verified (bool), categories[], holders {count,
distribution_percentage {top_10, 11_20, 21_40, rest} (Solana keys), last_updated}, mint_authority (string, e.g. "no"),
freeze_authority (string), is_honeypot (boolean | "unknown"), is_nsfw (bool), developer_address, developer_holding_percentage, launchpad_details`.
Holders data is beta. Cache 10 min.

### 7. `GET /key`
Response: `plan, rate_limit_request_per_minute, monthly_call_credit, current_total_monthly_calls, current_remaining_monthly_calls,
api_key_rate_limit_request_per_minute, api_key_monthly_call_credit, api_key_current_total_monthly_calls`.
Use it in `/api/health` (server-only, admin token), never exposed publicly.

## Not used (on purpose)
- `/exchange_rates` is BTC-based. A two-hop conversion adds error, so use `usd-coin` vs fiat directly.
- WebSockets and webhooks: not needed for a 30-second quote. Webhooks aren't part of hackathon access.

## Caching design
In-process LRU (`Map` + TTL) plus Redis on deploy for cross-instance reuse. Key = endpoint + sorted params (never the API key).
Single-flight per key. TTLs: currencies 24 h · fiat rate 60 s · wallet balances 15 s · tokens/multi 30 s · token_price 15 s ·
token info 10 min. Quote-time reads bypass the cache if the cached entry is older than 30 s.

## Attribution
Show **"Data by CoinGecko API"** linked to `https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral` beside
every price, rate or liquidity figure. Onchain figures may alternatively say "On-chain data by GeckoTerminal". Don't
modify logos. Never claim partnership or endorsement.
