import { z } from "zod";

/** Nullable string decimal — CoinGecko onchain numeric fields are strings */
const dec = z.string().nullable();
const decNonNull = z.string();

// 1. /simple/supported_vs_currencies
export const SupportedCurrenciesSchema = z.array(z.string());
export type SupportedCurrencies = z.infer<typeof SupportedCurrenciesSchema>;

// 2. /simple/price
export const SimplePriceSchema = z.object({
  "usd-coin": z.record(z.string(), z.union([z.number(), z.string()])),
});
export type SimplePrice = z.infer<typeof SimplePriceSchema>;

// 3. /onchain/wallets/{address}/balances
export const WalletBalanceItemSchema = z.object({
  network: z.string(),
  address: z.string().nullable(),
  token_type: z.string(), // "native" | "spl" | ...
  name: z.string().nullable(),
  symbol: z.string().nullable(),
  decimals: z.number().nullable(),
  coingecko_coin_id: z.string().nullable(),
  balance_raw: decNonNull,
  balance: dec,
  price_usd: dec,
  value_usd: dec,
  h24_price_change_percentage: dec.optional(),
  total_reserve_in_usd: dec.optional(),
});
export type WalletBalanceItem = z.infer<typeof WalletBalanceItemSchema>;

export const WalletBalancesSchema = z.object({
  data: z.object({
    attributes: z.object({
      wallet_address: z.string(),
      total_value_usd: dec,
      balances: z.array(WalletBalanceItemSchema),
    }),
  }),
});
export type WalletBalances = z.infer<typeof WalletBalancesSchema>;

// 4. /onchain/networks/solana/tokens/multi/{addresses}
const LaunchpadDetailsSchema = z.object({
  graduation_percentage: z.number().nullable().optional(),
  completed: z.boolean().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  migrated_destination_pool_address: z.string().nullable().optional(),
}).nullable().optional();

export const TokenMultiAttributesSchema = z.object({
  address: z.string(),
  name: z.string().nullable(),
  symbol: z.string().nullable(),
  decimals: z.number().nullable(),
  image_url: z.string().nullable().optional(),
  coingecko_coin_id: z.string().nullable().optional(),
  price_usd: dec,
  total_reserve_in_usd: dec,
  volume_usd: z.object({ h24: dec }).nullable().optional(),
  market_cap_usd: dec.optional(),
  last_trade_timestamp: dec.optional(),
  launchpad_details: LaunchpadDetailsSchema,
});
export type TokenMultiAttributes = z.infer<typeof TokenMultiAttributesSchema>;

export const TokensMultiSchema = z.object({
  data: z.array(z.object({
    attributes: TokenMultiAttributesSchema,
  })),
});
export type TokensMulti = z.infer<typeof TokensMultiSchema>;

// 5. /onchain/simple/networks/solana/token_price/{addresses}
export const TokenPriceSchema = z.object({
  data: z.object({
    attributes: z.object({
      token_prices: z.record(z.string(), dec),
      total_reserve_in_usd: z.record(z.string(), dec).optional(),
      h24_volume_usd: z.record(z.string(), dec).optional(),
      last_trade_timestamp: z.record(z.string(), dec).optional(),
    }),
  }),
});
export type TokenPrice = z.infer<typeof TokenPriceSchema>;

// 6. /onchain/networks/solana/tokens/{address}/info
export const TokenInfoSchema = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(),
      name: z.string().nullable(),
      symbol: z.string().nullable(),
      decimals: z.number().nullable(),
      image_url: z.string().nullable().optional(),
      gt_score: z.number().nullable().optional(),
      gt_verified: z.boolean().nullable().optional(),
      mint_authority: z.string().nullable().optional(),
      freeze_authority: z.string().nullable().optional(),
      is_honeypot: z.union([z.boolean(), z.literal("unknown")]).nullable().optional(),
      launchpad_details: LaunchpadDetailsSchema,
    }),
  }),
});
export type TokenInfo = z.infer<typeof TokenInfoSchema>;

// 7. /key
export const KeyInfoSchema = z.object({
  plan: z.string().optional(),
  rate_limit_request_per_minute: z.number().optional(),
  monthly_call_credit: z.number().optional(),
  current_total_monthly_calls: z.number().optional(),
  current_remaining_monthly_calls: z.number().optional(),
});
export type KeyInfo = z.infer<typeof KeyInfoSchema>;

// Error response shape
export const CgErrorSchema = z.object({
  status: z.object({
    error_code: z.number(),
    error_message: z.string(),
  }).optional(),
});
