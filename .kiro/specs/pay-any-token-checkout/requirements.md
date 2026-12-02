# Requirements: Pay-with-any-token checkout

Playbook: `.kiro/skills/pay-any-token-checkout/SKILL.md`. Rules: `AGENTS.md`.

### R1 Merchant pricing
As the demo merchant, I want to price in naira (or another supported fiat), so that I don't need to know crypto prices.
1. WHEN the merchant submits an amount and currency with a valid admin token THE SYSTEM SHALL create a payment with a USDC target computed from CoinGecko `/simple/price` (usd-coin vs fiat), rounded up to 6 dp.
2. WHEN the currency isn't in both the fiat allowlist and `/simple/supported_vs_currencies` THE SYSTEM SHALL reject it.
3. WHEN the CoinGecko rate is older than 10 minutes THE SYSTEM SHALL refuse to create the payment (`RATE_STALE`).
4. WHEN the same Idempotency-Key is reused THE SYSTEM SHALL return the original payment.
5. WHEN the merchant's USDC token account doesn't exist THE SYSTEM SHALL refuse with `MERCHANT_NOT_READY`.

### R2 Token discovery and liquidity gate
As a shopper, I want to see which of my tokens can pay, so that I don't waste time or money.
1. WHEN a wallet connects THE SYSTEM SHALL list its tokens using CoinGecko onchain data, with balances verified by RPC.
2. THE SYSTEM SHALL mark a token "Can't pay" if any hard-stop rule L0–L7, B1 or B2 applies, with one plain-language sentence.
3. WHEN a client requests an attempt for a stopped token THE SYSTEM SHALL refuse it server-side (422).
4. THE SYSTEM SHALL show "Data by CoinGecko API" next to every CoinGecko-derived figure.

### R3 One-signature payment
As a shopper, I want to approve one transaction, so that the swap and payment happen together.
1. WHEN a token passes the gate THE SYSTEM SHALL build one v0 transaction containing the Jupiter swap, an exact-amount USDC transferChecked to the merchant with a reference key, and a memo.
2. THE SYSTEM SHALL simulate it and prove the merchant delta equals the target before asking for a signature.
3. WHEN the signed transaction's message differs from the built one THE SYSTEM SHALL reject it.
4. WHEN the quote is older than 30 s THE SYSTEM SHALL refuse the signed transaction.

### R4 Proof of payment
As a merchant and shopper, I want "Paid" to mean paid.
1. THE SYSTEM SHALL mark a payment confirmed only after `verifyPayment()` passes on a confirmed transaction.
2. WHEN a transaction fails, expires or fails verification THE SYSTEM SHALL never display "Paid".
3. THE SYSTEM SHALL allow at most one in-flight attempt per payment.
4. WHEN the browser closes mid-payment THE SYSTEM SHALL recover the result via the reference key.

### R5 Safety, compliance and delivery
1. THE SYSTEM SHALL keep all API keys and keyed URLs server-side, and the repository SHALL contain no secrets.
2. THE SYSTEM SHALL inspect every transaction against the program and instruction allowlist.
3. THE README SHALL include setup, How CoinGecko API is used, How Solana is used, 2–4 screenshots and `.env.example`.
4. Delivery SHALL be complete by 15 Dec 2026 23:59 UTC with a demo script ≤ 3 minutes.
