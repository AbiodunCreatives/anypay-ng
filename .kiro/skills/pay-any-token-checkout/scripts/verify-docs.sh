#!/usr/bin/env bash
# Re-checks that the docs this skill was written against still contain the fields we rely on.
# Read-only: only fetches public docs. No API keys used. Exit 1 if something we depend on disappeared.
set -uo pipefail
fail=0
check() { local url="$1"; shift; local body; body=$(curl -fsSL --max-time 30 "$url") || { echo "FETCH FAIL $url"; fail=1; return; }
  for needle in "$@"; do grep -q -- "$needle" <<<"$body" || { echo "MISSING '$needle' in $url"; fail=1; }; done; echo "ok  $url"; }
check https://developers.jup.ag/docs/api-reference/swap/build.md otherAmountThreshold setupInstructions swapInstruction cleanupInstruction addressesByLookupTableAddress blockhashWithMetadata maxBytes priceImpactPct
check https://developers.jup.ag/docs/api-reference/swap/order.md receiver ExactIn otherAmountThreshold requestId
check https://developers.jup.ag/docs/swap/build/common-instructions.md "Instruction ordering" createAssociatedTokenAccountIdempotent
check https://docs.coingecko.com/reference/wallet-token-balances.md balance_raw total_reserve_in_usd "Analyst"
check https://docs.coingecko.com/reference/tokens-data-contract-addresses.md total_reserve_in_usd launchpad_details last_trade_timestamp
check https://docs.coingecko.com/reference/onchain-simple-price.md include_total_reserve_in_usd token_prices
check https://docs.coingecko.com/reference/token-info-contract-address.md is_honeypot gt_score
check https://docs.coingecko.com/reference/simple-price.md include_last_updated_at vs_currencies
check https://docs.coingecko.com/docs/errors-and-rate-limits.md 10005 10010 429
curl -fsSL --max-time 30 "https://api.coingecko.com/api/v3/simple/supported_vs_currencies" | grep -q '"ngn"' && echo "ok  ngn in supported_vs_currencies" || { echo "MISSING ngn in supported_vs_currencies"; fail=1; }
grep -q "superseded by" <(curl -fsSL --max-time 30 https://developers.jup.ag/docs/ultra.md 2>/dev/null) && echo "ok  Ultra still superseded (use Swap V2)" || echo "note: Ultra deprecation text changed, re-read Jupiter docs"
exit $fail
