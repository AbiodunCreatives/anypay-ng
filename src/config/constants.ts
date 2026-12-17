// Payment and money constants.

/** Payment link TTL: 30 minutes */
export const PAYMENT_TTL_SECONDS = 1800;

/** Hard cap per payment in naira */
export const MAX_PAYMENT_FIAT: Record<string, number> = {
  ngn: 300_000, // ~$200 at ₦1500/USDC
};

/** Only NGN is supported (PAJ Cash is Nigeria-focused) */
export const FIAT_ALLOWLIST = ["ngn"] as const;
export type FiatCurrency = (typeof FIAT_ALLOWLIST)[number];
