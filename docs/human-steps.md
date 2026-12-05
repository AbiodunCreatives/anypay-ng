# Human steps — things only Abiodun can do

## Phase 0 — before building (some already done)

1. **CoinGecko Analyst key** — Claim via the Tally form linked in the hackathon listing. Deadline: 12 Dec 2026 23:59 UTC. Put in `.env.local` as `COINGECKO_API_KEY=<your-key-here>`.

2. **Jupiter API key** — Sign up at https://developers.jup.ag/portal (Free tier = 1 RPS). Put in `.env.local` as `JUPITER_API_KEY=...`.

3. **Keyed RPC URL** — Sign up for Helius (https://helius.dev), QuickNode or Triton free tier. Put in `.env.local` as `SOLANA_RPC_URL=https://...`.

4. **Merchant wallet** — Create a fresh Phantom account. Copy the public address into `.env.local` as `MERCHANT_WALLET=...`. **Never put the private key anywhere.** Send 0.01 USDC to this wallet once to create its USDC token account (required before the checkout can receive payments).

5. **Shopper test wallet** — A separate Phantom/Solflare wallet app on your phone (it scans the checkout QR) with ~$15 SOL, ~$2 USDC, and one small memecoin balance for the thin-token demo. Keep ~0.02 SOL for fees.

6. **Copy `.env.example` to `.env.local`** and fill in all 6 required values above. Run `pnpm dev` and check the app starts.

## Phase 10 — smoke testing

7. **Scan and approve the test payments** — The dry runs simulate only. For the §B manual smoke tests (mainnet), deploy first (wallets only accept https links), open the payment page on a laptop, pick a token, scan the QR with the shopper wallet app on your phone (or open the page on the phone and tap "Open in wallet"), and approve. There is no connect step. Run `DRYRUN_SHOPPER=<pubkey> pnpm dryrun:scan <url> <paymentId>` against the deploy first.

## Phase 13 — demo and submission

8. **Record the demo video** — 3-minute screen recording following `docs/demo-script.md`. Do not include any secret keys or private wallet seed phrases in the recording.

9. **Take 2–4 screenshots** — Save to `docs/screenshots/` for the README.

10. **Submit on Superteam Earn** — Go to https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/, fill in the form using the draft answers in `docs/submission.md`. Deadline: 15 Dec 2026 23:59 UTC.

11. **Deploy to Vercel** — Run `vercel --prod` or push to GitHub (connected repo). Set all env vars in the Vercel dashboard. The live URL goes in the README and submission form.
