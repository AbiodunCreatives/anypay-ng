# Reference code (typechecked)

These files compiled cleanly with `tsc --strict` on 1 Dec 2026 against:
`@solana/kit@8.6.0`, `@solana-program/token@0.18.0`, `@solana-program/memo@0.16.0`,
`@solana-program/compute-budget@0.20.0`, `@solana-program/system@0.16.0`, TypeScript 5.

They are **starting points**, not drop-ins. Copy them into `src/lib/solana/`, add `import "server-only";`, wire
config, and write the tests from `../smoke-tests.md` before relying on them. They haven't been run against
live mainnet transactions yet (no funded wallet was available when this pack was written).

- `buildPaymentTx.ts`: Jupiter `/build` instructions + createATA(shopper USDC) + transferChecked(+reference) + memo, as one v0 tx with ALTs and a size check.
- `simulateAndSubmit.ts`: pre-sign simulation that returns the merchant ATA delta, the signed-tx checks (message hash, signature, no extra signers) and send.
- `inspectTx.ts`: program allowlist and instruction rules (decompiles with lookup tables).
- `verify.ts`: the only path to "paid": confirmed tx, `meta.err === null`, reference, merchant USDC delta, memo, fee-payer signature.
