---
inclusion: always
---
# Tech stack (verified 1 Dec 2026, re-check versions with `npm view <pkg> version` at bootstrap)

| Concern | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 App Router + TypeScript strict | `npm view next version` gave 16.4.6. Route handlers for the API, Node runtime (`export const runtime = "nodejs"`). |
| Package manager | pnpm | Commit `pnpm-lock.yaml`. |
| Server Solana SDK | `@solana/kit` 8.x + `@solana-program/token`, `@solana-program/memo`, `@solana-program/system`, `@solana-program/compute-budget` | Builds, simulates, sends and verifies transactions. v8+ is also what Jupiter requires for v1 transactions. |
| Wallet UI | `@solana/wallet-adapter-react` 0.15.x + `-react-ui` 0.9.x + `@solana/web3.js@1.99.0` (client only) | Adapter peer-dep is `@solana/web3.js ^1.99.0`. **`npm i @solana/web3.js` now installs 3.x, so pin `@1.99.0`.** On the client, web3.js is used only to deserialize/serialize `VersionedTransaction` for `signTransaction`. Wallet Standard wallets (Phantom, Solflare, Backpack) appear automatically, so pass `wallets={[]}`. |
| Swap | Jupiter **Swap API V2 `/build`** (`https://api.jup.ag/swap/v2/build`) | Returns raw instructions, so we can add the USDC transfer, reference and memo in the same transaction. Ultra is superseded by Swap V2 and must not be used. `/order` with `receiver` is the documented fallback. |
| Market data | CoinGecko **Pro** API `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key` | Analyst plan: 500 calls/min, 500k credits/month. Server-side only. |
| RPC | A keyed mainnet RPC (Helius, Triton, QuickNode or similar) in `SOLANA_RPC_URL` | The public `api.mainnet-beta.solana.com` is rate-limited, so use it only as a last resort. |
| Decimals | `decimal.js` for fiat and rates. `bigint` for token amounts | No floats for money. |
| Validation | `zod` on every API input and every external API response | Parse, don't trust. |
| Storage | `PaymentStore` interface with `memory` (tests), `file` (local dev) and `upstash-redis` (deploy) adapters | Vercel functions are stateless, so a deployed demo needs Redis. |
| Tests | `vitest` + `msw` (HTTP fixtures) + `@playwright/test` (E2E) + `solana-test-validator` (local chain) | |
| Lint/format | `eslint` (next config) + `prettier` | |
| Deploy | Vercel (Hobby) | Env vars set in the Vercel dashboard, never committed. |

## Key constants (mainnet)
- USDC mint: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 decimals, classic SPL Token program)
- Wrapped SOL mint: `So11111111111111111111111111111111111111112` (9 decimals)
- Devnet USDC (Circle): `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6 decimals, verified on devnet RPC)
- SPL Token program: `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`
- Token-2022 program: `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`
- Associated Token program: `ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL`
- Memo program: `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`
- Jupiter aggregator program: **read it from `swapInstruction.programId` in a live `/build`
  response and pin it in `src/config/programs.ts`** (expected `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4`).
  Fail closed if it changes.

## Conventions
- Pin every Solana-related dependency to an exact version. Avoid `@solana/web3.js` 1.95.6 and 1.95.7
  (the Dec 2024 compromised releases).
- Server-only modules start with `import "server-only";`.
- All env reads go through `src/config/env.ts` (zod-validated). The client gets only `NEXT_PUBLIC_*`.
