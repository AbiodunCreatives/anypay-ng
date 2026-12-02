---
inclusion: always
---
# Project structure

```
/                         repo root (GitHub: AbiodunCreatives/<repo>)
├─ AGENTS.md              always-on agent rules
├─ .kiro/                 steering, skills, specs, settings
├─ .env.example           every variable, no real values
├─ README.md              judge-facing (setup, How CoinGecko API is used, How Solana is used, screenshots)
├─ docs/
│  ├─ decisions.md        dated log of design changes and doc contradictions
│  ├─ human-steps.md      things only Abiodun can do
│  ├─ submission.md       draft answers for the Earn form (never submitted by the agent)
│  ├─ demo-script.md      3-minute video script
│  └─ screenshots/        2–4 PNG/GIF for README
├─ src/
│  ├─ app/
│  │  ├─ merchant/new/page.tsx
│  │  ├─ pay/[paymentId]/page.tsx
│  │  ├─ pay/[paymentId]/receipt/page.tsx
│  │  └─ api/
│  │     ├─ currencies/route.ts                 GET supported fiat list
│  │     ├─ payments/route.ts                   POST create payment (admin token)
│  │     ├─ payments/[id]/route.ts              GET public payment view
│  │     ├─ payments/[id]/tokens/route.ts       GET ?wallet= token list + verdicts
│  │     ├─ payments/[id]/attempts/route.ts     POST create attempt (quote + build + simulate)
│  │     ├─ payments/[id]/attempts/[aid]/submit/route.ts   POST signed tx
│  │     └─ payments/[id]/status/route.ts       GET status (drives confirmation + reconciliation)
│  ├─ config/  env.ts, constants.ts, programs.ts, liquidity.ts
│  ├─ lib/
│  │  ├─ money/       fiat.ts (decimal), units.ts (bigint <-> UI), format.ts
│  │  ├─ coingecko/   client.ts, schemas.ts, cache.ts, ratelimit.ts
│  │  ├─ jupiter/     client.ts, schemas.ts, toKitInstruction.ts
│  │  ├─ solana/      rpc.ts, balances.ts, buildPaymentTx.ts, inspectTx.ts, simulate.ts, send.ts, verify.ts
│  │  ├─ liquidity/   rules.ts (pure), copy.ts
│  │  ├─ payments/    stateMachine.ts (pure), service.ts, store/{memory,file,redis}.ts
│  │  └─ security/    rateLimit.ts, headers.ts, ids.ts
│  └─ components/  WalletProvider.tsx, TokenList.tsx, PayButton.tsx, StatusPanel.tsx, Attribution.tsx, NetworkBanner.tsx
├─ scripts/  record-fixtures.ts, dryrun-mainnet.ts, setup-localnet.ts, check-bundle-secrets.sh
└─ tests/
   ├─ fixtures/{coingecko,jupiter,rpc}/*.json
   ├─ unit/  integration/  e2e/
   └─ msw/handlers.ts
```

Naming: files in kebab or camel case as above. Pure logic (state machine, liquidity rules,
money maths) has no I/O and is 100% unit-tested.
