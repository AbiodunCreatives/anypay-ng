import { WSOL_MINT } from "./constants";

/**
 * Tokens offered on the checkout page before anything is scanned. The shopper never connects a wallet,
 * so we cannot read balances; this list is what we show, each with a live CoinGecko liquidity verdict.
 * A shopper can still paste any other mint (it gets the same liquidity gate).
 * USDC is resolved from env (mainnet or devnet mint) by the service.
 */
export type CatalogToken = { mint: string; symbol: string; name: string; decimals: number };

export const MAINNET_CATALOG: readonly CatalogToken[] = [
  { mint: WSOL_MINT, symbol: "SOL", name: "Solana", decimals: 9 },
  { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", symbol: "USDT", name: "Tether USD", decimals: 6 },
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", name: "Jupiter", decimals: 6 },
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk", decimals: 5 },
];

/** Devnet has no real swap liquidity for the mainnet tokens, so only SOL is offered next to USDC. */
export const DEVNET_CATALOG: readonly CatalogToken[] = [
  { mint: WSOL_MINT, symbol: "SOL", name: "Solana", decimals: 9 },
];
