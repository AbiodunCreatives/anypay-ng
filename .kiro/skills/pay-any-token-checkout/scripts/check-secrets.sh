#!/usr/bin/env bash
# Fails (exit 1) if anything that looks like a secret is staged/tracked, or (with --stdin) present in piped text.
# Usage:  bash check-secrets.sh            # scan tracked + staged files in the repo
#         git log -p --all | bash check-secrets.sh --stdin   # scan full history
set -euo pipefail
PATTERNS=(
  'CG-[A-Za-z0-9]{20,}'                         # CoinGecko key prefix (Demo and Pro keys usually start with CG-)
  'x-cg-(pro|demo)-api-key["'"'"' :=]+[A-Za-z0-9-]{16,}'
  'x_cg_(pro|demo)_api_key=[A-Za-z0-9-]{16,}'
  '(COINGECKO|JUPITER)_API_KEY=[^[:space:]"'"'"']{8,}'
  'SOLANA_RPC_URL=https?://[^[:space:]]*(api[-_]?key|token|apikey)=[^[:space:]&]{8,}'
  'helius-rpc\.com/\?api-key=[A-Za-z0-9-]{16,}'
  'UPSTASH_REDIS_REST_TOKEN=[^[:space:]"'"'"']{8,}'
  'MERCHANT_ADMIN_TOKEN=[^[:space:]"'"'"']{8,}'
  '\[(\s*[0-9]{1,3}\s*,){63}\s*[0-9]{1,3}\s*\]'  # 64-byte JSON keypair array
  '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----'
)
scan() { local rc=0; for p in "${PATTERNS[@]}"; do if grep -E -n -H -- "$p" "$@" 2>/dev/null | grep -v -E '\.env\.example|check-secrets\.sh|docs/human-steps\.md|docs/decisions\.md' ; then rc=1; fi; done; return $rc; }
if [[ "${1:-}" == "--stdin" ]]; then
  tmp=$(mktemp); cat > "$tmp"; if scan "$tmp"; then rm -f "$tmp"; echo "secrets: clean (stdin)"; exit 0; else rm -f "$tmp"; echo "secrets: FOUND in history" >&2; exit 1; fi
fi
root=$(git rev-parse --show-toplevel 2>/dev/null || pwd); cd "$root"
# .env files other than .env.example must never be tracked
if git ls-files 2>/dev/null | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$'; then echo "secrets: a .env file is tracked" >&2; exit 1; fi
# Collect tracked + staged files (POSIX-compatible, macOS bash 3.2 safe)
files=()
while IFS= read -r f; do [[ -f "$f" ]] && files+=("$f"); done < <( (git ls-files; git diff --cached --name-only) 2>/dev/null | sort -u )
[[ ${#files[@]} -eq 0 ]] && { echo "secrets: nothing to scan"; exit 0; }
if scan "${files[@]}"; then echo "secrets: clean (${#files[@]} files)"; else echo "secrets: FOUND, remove before committing" >&2; exit 1; fi
