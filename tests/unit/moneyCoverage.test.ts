import { describe, it, expect } from "vitest";
import Decimal from "decimal.js";
import { formatFiat, formatTokenAmount, formatUsdc, sanitizeTokenString } from "@/lib/money/format";
import { parseFiatPerUsdc, isFiatAllowed } from "@/lib/money/fiat";
import { evaluateTokenPreQuote } from "@/lib/liquidity/rules";

describe("money helpers", () => {
  it("formatFiat uses the currency locale and drops trailing zeros", () => {
    expect(formatFiat(new Decimal("15000"), "ngn")).toContain("15,000");
    expect(formatFiat(new Decimal("12.5"), "usd")).toBe("$12.5");
    expect(formatFiat(new Decimal("1"), "zzz")).toBeTypeOf("string"); // unknown currency code falls back to en-US locale
  });
  it("formatTokenAmount keeps bigint precision and rounds down", () => {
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
  it("parseFiatPerUsdc accepts numbers and strings", () => {
    expect(parseFiatPerUsdc(1363.32).toString()).toBe("1363.32");
    expect(parseFiatPerUsdc("1446").toString()).toBe("1446");
  });
  it("isFiatAllowed is case-insensitive and rejects unknown currencies", () => {
    expect(isFiatAllowed("NGN")).toBe(true);
    expect(isFiatAllowed("xyz")).toBe(false);
  });
});

describe("liquidity: missing reserve", () => {
  it("a token with a price but no reserve data is treated as thin", () => {
    const r = evaluateTokenPreQuote({
      priceUsd: "1", totalReserveUsd: null, lastTradeTimestamp: String(Math.floor(Date.now() / 1000)),
      launchpadCompleted: null, isHoneypot: false, gtScore: null, gtVerified: null, freezeAuthority: null,
    }, 10);
    expect(r.stops).toContain("THIN_LIQUIDITY");
  });
});
