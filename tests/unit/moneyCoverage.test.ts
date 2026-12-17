import { describe, it, expect } from "vitest";
import Decimal from "decimal.js";
import { formatFiat, formatTokenAmount, formatUsdc, sanitizeTokenString } from "@/lib/money/format";
import { isFiatAllowed } from "@/lib/money/fiat";

describe("money helpers", () => {
  it("formatFiat uses the currency locale", () => {
    expect(formatFiat(new Decimal("15000"), "ngn")).toContain("15,000");
  });

  it("formatTokenAmount keeps precision and rounds down", () => {
    expect(formatTokenAmount(1_234_567_891n, 9)).toBe("1.234567");
    expect(formatTokenAmount(123_456_789_012_345_678n, 18, 4)).toBe("0.1234");
  });

  it("formatUsdc always shows 2 decimals, rounding down", () => {
    expect(formatUsdc(11_002_553n)).toBe("11.00");
    expect(formatUsdc(10_999_999n)).toBe("10.99");
  });

  it("sanitizeTokenString strips control and bidi-override characters and truncates", () => {
    expect(sanitizeTokenString("A\u202EB\u0000C")).toBe("ABC");
    expect(sanitizeTokenString("x".repeat(50), 5)).toBe("xxxxx");
  });

  it("isFiatAllowed accepts NGN only, rejects others", () => {
    expect(isFiatAllowed("ngn")).toBe(true);
    expect(isFiatAllowed("usd")).toBe(false);
    expect(isFiatAllowed("xyz")).toBe(false);
  });
});
