# Design decisions and doc contradictions

## 2026-12-02

### check-secrets.sh: `mapfile` replaced for macOS bash 3.2 compatibility
The pack's `check-secrets.sh` used `mapfile -t` (bash 4+). macOS ships bash 3.2.57. Replaced with a `while IFS= read -r` loop that is POSIX-compatible and produces identical behaviour. No security impact.

### vitest downgraded from 5.x to 2.1.9
vitest 5.x uses `Map.groupBy` (ES2024), which is not available in Node 20. Node 22 is recommended by the SKILL.md but the machine runs Node 20.19.0. Downgraded vitest to 2.1.9 (compatible with Node 18+). All tests pass.

### tsconfig.server.json added for typecheck
Next.js 16's TS plugin overrides `target` to ES5/ES2017 internally when running `tsc --noEmit`. Added `tsconfig.server.json` that extends the main tsconfig but strips the Next.js plugin, enabling correct ES2020 target for `pnpm typecheck`.
