import { describe, it, expect } from "vitest";
import Decimal from "decimal.js";
import { validateFiatAmount, isFiatAllowed } from "@/lib/money/fiat";
import { formatUnits, parseUnits, ceilDiv, toScaledBigint } from "@/lib/money/units";
import { formatUsdc, sanitizeTokenString } from "@/lib/money/format";

describe("validateFiatAmount", () => {
  it("accepts valid NGN amounts", () => {
    expect(validateFiatAmount("15000", "ngn")).toMatchObject({ ok: true });
    expect(validateFiatAmount("15000.50", "ngn")).toMatchObject({ ok: true });
    expect(validateFiatAmount("1", "ngn")).toMatchObject({ ok: true });
    expect(validateFiatAmount("0.01", "ngn")).toMatchObject({ ok: true });
  });

  it("rejects invalid formats", () => {
    expect(validateFiatAmount("0", "ngn")).toMatchObject({ ok: false, code: "AMOUNT_ZERO" });
    expect(validateFiatAmount("-100", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
    expect(validateFiatAmount("1.234", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
    expect(validateFiatAmount("abc", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
    expect(validateFiatAmount("1234567890", "ngn")).toMatchObject({ ok: false, code: "INVALID_FORMAT" });
  });

  it("rejects amounts exceeding the NGN cap", () => {
    expect(validateFiatAmount("300001", "ngn")).toMatchObject({ ok: false, code: "AMOUNT_TOO_LARGE" });
    expect(validateFiatAmount("300000", "ngn")).toMatchObject({ ok: true });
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
  it("formats 9-decimal tokens correctly", () => {
    expect(formatUnits(1_000_000_000n, 9)).toBe("1");
    expect(formatUnits(500_000_000n, 9)).toBe("0.5");
  });
});

describe("parseUnits", () => {
  it("converts decimal string to atomic", () => {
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
    expect(formatUsdc(11_003_456n)).toBe("11.00");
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
  it("accepts NGN", () => {
    expect(isFiatAllowed("ngn")).toBe(true);
  });
  it("rejects unknown currencies", () => {
    expect(isFiatAllowed("usd")).toBe(false);
    expect(isFiatAllowed("xyz")).toBe(false);
  });
});
