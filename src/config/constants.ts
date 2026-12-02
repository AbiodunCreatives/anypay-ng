// All token amounts are bigint in base units. All times are seconds (Unix).

/** USDC has 6 decimal places on both mainnet and devnet. */
export const USDC_DECIMALS = 6;

/** Wrapped SOL mint address */
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** Native SOL is represented by this address in CoinGecko wallet balances */
export const NATIVE_SOL_CG_ADDRESS = WSOL_MINT;

/** Reserve 0.01 SOL (10_000_000 lamports) for transaction fees when paying with SOL */
export const FEE_RESERVE_LAMPORTS = 10_000_000n;

/** Payment link TTL: 30 minutes */
export const PAYMENT_TTL_SECONDS = 1800;

/** Fiat rate lock before refresh: 10 minutes */
export const PRICE_LOCK_SECONDS = 600;

/** Quote TTL: 30 seconds */
export const QUOTE_TTL_SECONDS = 30;

/** CoinGecko rate is considered stale if older than 10 minutes */
export const RATE_STALE_SECONDS = 600;

/** Hard cap: USD equivalent max payment for the demo */
export const MAX_PAYMENT_USD = 200;

/** Max payment fiat amounts per currency (rough USD equivalent caps) */
export const MAX_PAYMENT_FIAT: Record<string, number> = {
  ngn: 300_000, // ~$200 at ₦1500/USDC
  usd: 200,
  eur: 185,
  gbp: 160,
  cad: 270,
  aud: 310,
  myr: 950,
  php: 11_500,
};

/** Fiat currencies we support (must also be in CoinGecko /simple/supported_vs_currencies) */
export const FIAT_ALLOWLIST = ["ngn", "eur", "gbp", "cad", "aud", "myr", "php", "usd"] as const;
export type FiatCurrency = (typeof FIAT_ALLOWLIST)[number];

/** Max slippage in basis points */
export const MAX_SLIPPAGE_BPS = 100;

/** Default slippage for liquid tokens */
export const SLIPPAGE_LIQUID_BPS = 50;

/** Slippage for less liquid tokens */
export const SLIPPAGE_THIN_BPS = 100;

/** Liquidity threshold to use lower slippage */
export const LIQUID_RESERVE_USD = 1_000_000;

/** Solana program addresses */
export const PROGRAMS = {
  TOKEN: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  TOKEN_2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ATA: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  MEMO: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  SYSTEM: "11111111111111111111111111111111",
  COMPUTE_BUDGET: "ComputeBudget111111111111111111111111111111",
  // Jupiter program is read from a live /build response and pinned in programs.ts
} as const;

/** Max CU price in microlamports */
export const MAX_CU_PRICE_MICROLAMPORTS = 2_000_000;

/** Tx size limit in bytes */
export const MAX_TX_BYTES = 1232;

/** Initial maxBytes hint to Jupiter /build */
export const JUPITER_MAX_BYTES_INITIAL = 900;
