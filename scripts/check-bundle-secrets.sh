#!/usr/bin/env bash
# Run after `pnpm build`. Fails if anything secret-shaped is in the client bundle (.next/static)
# or in prerendered HTML. To make the check strong, build with distinctive canary values, e.g.
#   COINGECKO_API_KEY=CANARY_CG_KEY_0123456789 SOLANA_RPC_URL=https://canary-rpc.example/?api-key=CANARY_RPC_0123456789 pnpm build
# and pass them as CANARY_* env vars here; this script then greps for those exact strings too.
set -euo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
[[ -d .next/static ]] || { echo "bundle-secrets: .next/static not found, run pnpm build first" >&2; exit 1; }
dirs=(.next/static)
[[ -d .next/server/app ]] && dirs+=(.next/server/app)   # prerendered HTML/RSC payloads (not server chunks)
rc=0
check() { # pattern, label
  if grep -R -E -l -- "$1" "${dirs[@]}" 2>/dev/null | head -5 | grep .; then echo "bundle-secrets: FOUND $2" >&2; rc=1; fi
}
check 'CG-[A-Za-z0-9]{20,}' 'CoinGecko key prefix'
check 'x-cg-(pro|demo)-api-key' 'x-cg header name'
check 'x_cg_(pro|demo)_api_key' 'x_cg query param'
check 'helius-rpc\.com|api-key=[A-Za-z0-9-]{16,}' 'keyed RPC URL'
for v in CANARY_CG CANARY_JUP CANARY_RPC CANARY_ADMIN CANARY_UPSTASH; do
  val="${!v:-}"; [[ -n "$val" ]] && check "$(printf '%s' "$val" | sed 's/[][\.*^$/]/\\&/g')" "canary $v"
done
[[ $rc -eq 0 ]] && echo "bundle-secrets: clean (${dirs[*]})"
exit $rc
