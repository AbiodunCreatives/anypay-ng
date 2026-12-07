/** All liquidity rule thresholds in one place. Unit-tested at their boundaries. */
export const LIQ = {
  /** L1: Absolute floor of pool reserve across all pools (CoinGecko total_reserve_in_usd) */
  MIN_TOTAL_RESERVE_USD: 50_000,

  /** L2: Reserve must be at least this multiple of the payment's USD value */
  MIN_RESERVE_MULTIPLE: 200,

  /** L3: A trade must have occurred within this many seconds (1 hour) */
  MAX_LAST_TRADE_AGE_SECONDS: 3_600,

  /**
   * L3 exception: CoinGecko omits last_trade_timestamp for the very deepest pools (SOL, USDC).
   * A missing timestamp is only treated as stale below this reserve; above it the pool trades constantly.
   */
  DEEP_POOL_RESERVE_USD: 1_000_000,

  /** L5: Jupiter priceImpactPct as a decimal ratio (0.01 = 1%) */
  MAX_PRICE_IMPACT_PCT: 1.0,

  /** L6: Effective swap cost vs CoinGecko market price, in percent */
  MAX_CG_DEVIATION_PCT: 3.0,

  /** C1: GT score below this triggers a Caution (not a Stop) */
  MIN_GT_SCORE_CAUTION: 30,
} as const;
