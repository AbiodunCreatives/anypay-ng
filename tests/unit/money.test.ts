import { describe, it, expect } from "vitest";
import Decimal from "decimal.js";
import { validateFiatAmount, fiatToUsdcAtomic, parseFiatPerUsdc, isFiatAllowed } from "@/lib/money/fiat";
import { formatUnits, parseUnits, ceilDiv, toScaledBigint } from "@/lib/money/units";
import { formatUsdc, sanitizeTokenString } from "@/lib/money/format";

describe("validateFiatAmount", () => {
  it("accepts valid amounts", () => {
    expect(validateFiatAmount("15000", "ngn")).toMatchObject({ ok: true });
    expect(validateFiatAmount("15000.50", "ngn")).toMatchObject({ ok: true });
    expect(validateFiatAmount("1", "usd")).toMatchObject({ ok: true });
    expect(validateFiatAmount("0.01", "usd")).toMatchObject({ ok: true });
  });

  it("rejects invalid formats", () => {
    expect(validateFiatAmount("0", "ngn")).toMatchObject({ ok: false, code: "AMOUNT_ZERO" });
    expect(validateFiatAmount("-100", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
    expect(validateFiatAmount("1.234", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
    expect(validateFiatAmount("abc", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
    expect(validateFiatAmount("1234567890", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
  });

  it("rejects amounts exceeding the cap", () => {
    expect(validateFiatAmount("300001", "ngn")).toMatchObject({ ok: false, code: "AMOUNT_TOO_LARGE" });
    expect(validateFiatAmount("300000", "ngn")).toMatchObject({ ok: true });
  });
});

describe("fiatToUsdcAtomic", () => {
  it("rounds up — merchant never short-changed", () => {
    // ₦15,000 / ₦1363.32 = 11.0025... → rounds up to 11.003 USDC = 11_003_000 atomic
    const fiat = new Decimal("15000");
    const rate = new Decimal("1363.32");
    const atomic = fiatToUsdcAtomic(fiat, rate);
    expect(atomic).toBeGreaterThan(11_002_000n);
    expect(atomic).toBeLessThanOrEqual(11_003_000n);
  });

  it("produces an exact result when evenly divisible", () => {
    const fiat = new Decimal("1363.32");
    const rate = new Decimal("1363.32");
    const atomic = fiatToUsdcAtomic(fiat, rate);
    expect(atomic).toBe(1_000_000n); // exactly 1 USDC
  });

  it("always rounds up, never down", () => {
    // 1 / 3 = 0.333...3 → rounds up to 0.333334 = 333334 atomic
    const atomic = fiatToUsdcAtomic(new Decimal("1"), new Decimal("3"));
    expect(atomic).toBe(333334n);
  });
});

describe("ceilDiv", () => {
  it("divides exactly", () => {
    expect(ceilDiv(10n, 2n)).toBe(5n);
  });

  it("rounds up", () => {
    expect(ceilDiv(11n, 2n)).toBe(6n);
    expect(ceilDiv(1n, 3n)).toBe(1n);
  });

  it("throws on zero divisor", () => {
    expect(() => ceilDiv(10n, 0n)).toThrow();
  });
});

describe("formatUnits", () => {
  it("formats USDC correctly", () => {
    expect(formatUnits(1_000_000n, 6)).toBe("1");
    expect(formatUnits(11_003_456n, 6)).toBe("11.003456");
  });

  it("formats SOL lamports correctly", () => {
    expect(formatUnits(1_000_000_000n, 9)).toBe("1");
    expect(formatUnits(500_000_000n, 9)).toBe("0.5");
  });
});

describe("parseUnits", () => {
  it("converts USDC string to atomic", () => {
    expect(parseUnits("11.003456", 6)).toBe(11_003_456n);
  });

  it("rounds up", () => {
    expect(parseUnits("0.0000001", 6)).toBe(1n);
  });
});

describe("toScaledBigint", () => {
  it("scales a Decimal to bigint", () => {
    expect(toScaledBigint(new Decimal("1.234567"), 6)).toBe(1_234_567n);
  });
});

describe("formatUsdc", () => {
  it("formats 2dp with trailing zeros", () => {
    expect(formatUsdc(11_003_456n)).toBe("11.00"); // 2dp, rounds down
    expect(formatUsdc(1_000_000n)).toBe("1.00");
  });
});

describe("sanitizeTokenString", () => {
  it("strips control characters", () => {
    expect(sanitizeTokenString("SOL\u0000X")).toBe("SOLX");
  });

  it("strips RTL override characters", () => {
    expect(sanitizeTokenString("SOL\u202EUSDC")).toBe("SOLUSDC");
  });

  it("truncates to maxLen", () => {
    expect(sanitizeTokenString("A".repeat(50), 32)).toHaveLength(32);
  });
});

describe("isFiatAllowed", () => {
  it("accepts valid currencies", () => {
    expect(isFiatAllowed("ngn")).toBe(true);
    expect(isFiatAllowed("usd")).toBe(true);
  });

  it("rejects unknown currencies", () => {
    expect(isFiatAllowed("xyz")).toBe(false);
    expect(isFiatAllowed("btc")).toBe(false);
  });
});
