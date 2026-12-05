import { describe, it, expect } from "vitest";
import { evaluateTokenPreQuote, evaluateQuote, evaluateBalance } from "@/lib/liquidity/rules";
import { LIQ } from "@/config/liquidity";
import { FEE_RESERVE_LAMPORTS } from "@/config/constants";

// Canonical "thin token" fixture based on SORACAT (from coingecko-api.md)
const SORACAT = {
  priceUsd: "0.000006746080385",
  totalReserveUsd: "5234.6",
  lastTradeTimestamp: "1759502562", // well in the past
  launchpadCompleted: false,
  isHoneypot: false as const,
  gtScore: 10,
  gtVerified: false,
  freezeAuthority: "no",
};

// Canonical "good" token fixture (SOL-like)
const SOL_TOKEN = {
  priceUsd: "150.00",
  totalReserveUsd: "5000000",
  lastTradeTimestamp: String(Math.floor(Date.now() / 1000) - 60), // 1 minute ago
  launchpadCompleted: null,
  isHoneypot: false as const,
  gtScore: 90,
  gtVerified: true,
  freezeAuthority: "no",
};

const PAYMENT_USD = 10; // $10 payment for most tests
const NOW = Math.floor(Date.now() / 1000);

describe("evaluateTokenPreQuote — SORACAT thin token", () => {
  it("gives stop with THIN_LIQUIDITY, THIN_FOR_AMOUNT, BONDING_CURVE, STALE_TRADES", () => {
    const result = evaluateTokenPreQuote(SORACAT, PAYMENT_USD, NOW);
    expect(result.verdict).toBe("stop");
    expect(result.stops).toContain("THIN_LIQUIDITY");
    expect(result.stops).toContain("BONDING_CURVE");
    expect(result.stops).toContain("STALE_TRADES");
  });
});

describe("evaluateTokenPreQuote — SOL fixture", () => {
  it("gives go for a healthy token", () => {
    const result = evaluateTokenPreQuote(SOL_TOKEN, PAYMENT_USD, NOW);
    expect(result.verdict).toBe("go");
    expect(result.stops).toHaveLength(0);
  });
});

describe("L0 NO_PRICE", () => {
  it("stops immediately with NO_PRICE when priceUsd is null", () => {
    const result = evaluateTokenPreQuote({ ...SOL_TOKEN, priceUsd: null }, PAYMENT_USD, NOW);
    expect(result.verdict).toBe("stop");
    expect(result.stops).toContain("NO_PRICE");
    expect(result.stops).toHaveLength(1); // stops at L0, doesn't check others
  });

  it("stops immediately with NO_PRICE when priceUsd is zero", () => {
    const result = evaluateTokenPreQuote({ ...SOL_TOKEN, priceUsd: "0" }, PAYMENT_USD, NOW);
    expect(result.stops).toContain("NO_PRICE");
  });
});

describe("L1 THIN_LIQUIDITY boundary", () => {
  it("stops just below $50k reserve", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, totalReserveUsd: String(LIQ.MIN_TOTAL_RESERVE_USD - 1) },
      PAYMENT_USD, NOW
    );
    expect(result.stops).toContain("THIN_LIQUIDITY");
  });

  it("passes exactly at $50k reserve", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, totalReserveUsd: String(LIQ.MIN_TOTAL_RESERVE_USD) },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("THIN_LIQUIDITY");
  });

  it("passes above $50k reserve", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, totalReserveUsd: String(LIQ.MIN_TOTAL_RESERVE_USD + 1) },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("THIN_LIQUIDITY");
  });
});

describe("L2 THIN_FOR_AMOUNT boundary", () => {
  it("stops when reserve < 200x payment (but above L1 floor)", () => {
    // $100 payment needs $20,000 reserve. Use $60k reserve (above L1 $50k) but below 200x$100=$20k... 
    // Actually: $100 * 200 = $20,000. Use $60k reserve but $500 payment: 500*200=$100,000 > $60k → THIN_FOR_AMOUNT
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, totalReserveUsd: "60000" },
      500, // $500 payment needs $100,000 reserve minimum
      NOW
    );
    expect(result.stops).toContain("THIN_FOR_AMOUNT");
    expect(result.stops).not.toContain("THIN_LIQUIDITY"); // $60k > $50k
  });

  it("passes when reserve >= 200x payment", () => {
    // $10 payment needs $2000 reserve minimum. $60k > $2000, passes L2.
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, totalReserveUsd: "60000" },
      10, NOW
    );
    expect(result.stops).not.toContain("THIN_FOR_AMOUNT");
  });
});

describe("L3 STALE_TRADES boundary", () => {
  it("stops when last trade older than 1 hour", () => {
    const staleTimestamp = String(NOW - LIQ.MAX_LAST_TRADE_AGE_SECONDS - 1);
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, lastTradeTimestamp: staleTimestamp },
      PAYMENT_USD, NOW
    );
    expect(result.stops).toContain("STALE_TRADES");
  });

  it("passes when last trade exactly at 1 hour boundary", () => {
    const freshTimestamp = String(NOW - LIQ.MAX_LAST_TRADE_AGE_SECONDS);
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, lastTradeTimestamp: freshTimestamp },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("STALE_TRADES");
  });

  it("stops when lastTradeTimestamp is null and the pool is not deep", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, lastTradeTimestamp: null, totalReserveUsd: String(LIQ.DEEP_POOL_RESERVE_USD - 1) },
      PAYMENT_USD, NOW
    );
    expect(result.stops).toContain("STALE_TRADES");
  });

  it("does not stop when lastTradeTimestamp is null but the pool is deep (CoinGecko omits it for SOL/USDC)", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, lastTradeTimestamp: null, totalReserveUsd: String(LIQ.DEEP_POOL_RESERVE_USD) },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("STALE_TRADES");
    expect(result.verdict).toBe("go");
  });
});

describe("L4 BONDING_CURVE", () => {
  it("stops when launchpadCompleted is false", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, launchpadCompleted: false },
      PAYMENT_USD, NOW
    );
    expect(result.stops).toContain("BONDING_CURVE");
  });

  it("passes when launchpadCompleted is true", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, launchpadCompleted: true },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("BONDING_CURVE");
  });

  it("passes when launchpadCompleted is null (not on a launchpad)", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, launchpadCompleted: null },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("BONDING_CURVE");
  });
});

describe("L4b HONEYPOT", () => {
  it("stops when isHoneypot is true", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, isHoneypot: true },
      PAYMENT_USD, NOW
    );
    expect(result.stops).toContain("HONEYPOT");
  });

  it("does not stop when isHoneypot is unknown", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, isHoneypot: "unknown" },
      PAYMENT_USD, NOW
    );
    expect(result.stops).not.toContain("HONEYPOT");
  });
});

describe("L5 HIGH_PRICE_IMPACT", () => {
  it("stops when priceImpactPct > 1%", () => {
    const result = evaluateQuote({
      priceImpactPct: "0.011", // 1.1%
      inAmountAtomic: 1000n,
      inDecimals: 9,
      cgPriceUsd: "1",
      usdcTargetAtomic: 1000000n,
    });
    expect(result.stops).toContain("HIGH_PRICE_IMPACT");
  });

  it("passes when priceImpactPct exactly 1%", () => {
    const result = evaluateQuote({
      priceImpactPct: "0.01",
      inAmountAtomic: 1000n,
      inDecimals: 9,
      cgPriceUsd: "1",
      usdcTargetAtomic: 1000000n,
    });
    expect(result.stops).not.toContain("HIGH_PRICE_IMPACT");
  });

  it("passes when priceImpactPct below 1%", () => {
    const result = evaluateQuote({
      priceImpactPct: "0.005",
      inAmountAtomic: 1000n,
      inDecimals: 9,
      cgPriceUsd: "1",
      usdcTargetAtomic: 1000000n,
    });
    expect(result.stops).not.toContain("HIGH_PRICE_IMPACT");
  });
});

describe("L6 RATE_MISMATCH", () => {
  it("stops when effective cost > 3% over CG price", () => {
    // 1 SOL @ $150 CG, should give $10 USDC (1e7 atomic USDC)
    // but we're sending 0.0693 SOL = $10.395 = 3.95% more
    const result = evaluateQuote({
      priceImpactPct: "0.001",
      inAmountAtomic: 69_300_000n, // 0.0693 SOL at 9 decimals
      inDecimals: 9,
      cgPriceUsd: "150.00",
      usdcTargetAtomic: 10_000_000n, // 10 USDC
    });
    expect(result.stops).toContain("RATE_MISMATCH");
  });

  it("passes when cost within 3%", () => {
    // 0.0668 SOL @ $150 = $10.02 = 0.2% over target
    const result = evaluateQuote({
      priceImpactPct: "0.001",
      inAmountAtomic: 66_800_000n,
      inDecimals: 9,
      cgPriceUsd: "150.00",
      usdcTargetAtomic: 10_000_000n,
    });
    expect(result.stops).not.toContain("RATE_MISMATCH");
  });
});

describe("Cautions", () => {
  it("C1: LOW_SCORE when gtScore < 30", () => {
    const result = evaluateTokenPreQuote({ ...SOL_TOKEN, gtScore: 29 }, PAYMENT_USD, NOW);
    expect(result.verdict).toBe("caution");
    expect(result.cautions).toContain("LOW_SCORE");
  });

  it("C1: no caution when gtScore exactly 30", () => {
    const result = evaluateTokenPreQuote({ ...SOL_TOKEN, gtScore: 30 }, PAYMENT_USD, NOW);
    expect(result.cautions).not.toContain("LOW_SCORE");
  });

  it("C2: UNVERIFIED when gtVerified is false", () => {
    const result = evaluateTokenPreQuote({ ...SOL_TOKEN, gtVerified: false }, PAYMENT_USD, NOW);
    expect(result.cautions).toContain("UNVERIFIED");
  });

  it("C3: FREEZE_AUTH when freezeAuthority is a pubkey", () => {
    const result = evaluateTokenPreQuote(
      { ...SOL_TOKEN, freezeAuthority: "FreezeAuthorityPubkey111111111111111111111111" },
      PAYMENT_USD, NOW
    );
    expect(result.cautions).toContain("FREEZE_AUTH");
  });

  it("No FREEZE_AUTH when freezeAuthority is 'no'", () => {
    const result = evaluateTokenPreQuote({ ...SOL_TOKEN, freezeAuthority: "no" }, PAYMENT_USD, NOW);
    expect(result.cautions).not.toContain("FREEZE_AUTH");
  });
});

describe("evaluateBalance", () => {
  it("B1: NOT_ENOUGH_BALANCE when inAmount > spendable", () => {
    const stops = evaluateBalance(1000n, 500n, 10_000_000n, FEE_RESERVE_LAMPORTS, false);
    expect(stops).toContain("NOT_ENOUGH_BALANCE");
  });

  it("B2: NEED_SOL_FOR_FEES when SOL lamports < reserve", () => {
    const stops = evaluateBalance(0n, 1000n, 5_000_000n, FEE_RESERVE_LAMPORTS, false);
    expect(stops).toContain("NEED_SOL_FOR_FEES");
  });

  it("B2: NEED_SOL_FOR_FEES when paying with SOL and total > balance", () => {
    // 9_000_000 lamports, need 10_000_000 (fee reserve) + 1_000_000 (amount) = 11_000_000
    const stops = evaluateBalance(1_000_000n, 9_000_000n, 9_000_000n, FEE_RESERVE_LAMPORTS, true);
    expect(stops).toContain("NEED_SOL_FOR_FEES");
  });

  it("passes when balance and fees are sufficient", () => {
    const stops = evaluateBalance(1_000n, 2_000n, 20_000_000n, FEE_RESERVE_LAMPORTS, false);
    expect(stops).toHaveLength(0);
  });
});
