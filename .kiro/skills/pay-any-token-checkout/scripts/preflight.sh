#!/usr/bin/env bash
# Release gate. Run from the repo root. Stops at the first failure.
set -euo pipefail
step() { echo; echo "== $*"; }
step "typecheck";        pnpm typecheck
step "lint";             pnpm lint
step "unit";             pnpm test
step "integration";      pnpm test:int
step "secrets (tree)";   bash .kiro/skills/pay-any-token-checkout/scripts/check-secrets.sh
step "secrets (history)"; git log -p --all | bash .kiro/skills/pay-any-token-checkout/scripts/check-secrets.sh --stdin
step "build";            pnpm build
step "bundle secrets";   bash scripts/check-bundle-secrets.sh
step "audit";            pnpm audit --prod --audit-level high
step "e2e (fixture)";    pnpm test:e2e
if command -v solana-test-validator >/dev/null; then step "localnet"; pnpm localnet; else echo "!! solana-test-validator not installed: localnet tests SKIPPED (install Agave CLI)"; fi
if [[ -n "${DRYRUN_SHOPPER:-}" ]]; then step "mainnet dry-run (simulate only)"; pnpm dryrun; else echo "!! DRYRUN_SHOPPER not set: mainnet dry-run SKIPPED"; fi
step "no-confirm-without-verify guard"
hits=$(grep -R -n -E "status:\s*['\"]confirmed['\"]" src | grep -v "src/lib/payments/service.ts" || true)
[[ -z "$hits" ]] || { echo "confirmed status set outside payments/service.ts:"; echo "$hits"; exit 1; }
echo; echo "PREFLIGHT PASSED"
