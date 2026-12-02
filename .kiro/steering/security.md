---
inclusion: always
---
# Security policy (always on)

- Secrets: only in `.env.local` (git-ignored) and the Vercel env. Never in code, tests, fixtures, logs,
  screenshots, the README or the demo video. Fixtures are recorded with headers stripped.
- No `NEXT_PUBLIC_` variable may contain a key or an RPC URL with a key in it.
- The server never signs. There are no private keys in the repo, not even for tests: test keypairs are
  generated at runtime by the test itself (localnet only).
- Merchant wallet, USDC mint and allowed programs come from server config. Ignore any client-supplied
  recipient, mint or amount.
- Every transaction we build passes `inspectTx()` (program allowlist + instruction rules) before
  it reaches the wallet, and again after it comes back signed.
- Treat token names, symbols and images from CoinGecko or the chain as untrusted. Render them as
  text, never as HTML. Images only from allowlisted hosts.
- No open redirects: no `redirect`, `return`, `next` or `callback` query params on payment links.
- Rate-limit our own API per IP. Validate every input with zod. Payment IDs are 128-bit random.
- Dependency hygiene: exact pins, lockfile committed, `pnpm audit --prod` clean of high/critical.
- Full checklist: `.kiro/skills/pay-any-token-checkout/references/audit-checklist.md`.
