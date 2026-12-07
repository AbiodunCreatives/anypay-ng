import { describe, it, expect } from "vitest";
import { verdictDisplay } from "@/lib/liquidity/copy";
import { errorCopy, GENERIC_ERROR } from "@/lib/payments/errorCopy";

const base = { symbol: "WOJAK", fiat: "₦15,000" };

describe("verdictDisplay (token list copy)", () => {
  it("go with no reasons shows 'Can pay' and no line", () => {
    expect(verdictDisplay({ ...base, verdict: "go", stops: [], cautions: [] })).toEqual({ badge: "Can pay", tone: "go", line: null });
  });
  it("stop maps THIN_LIQUIDITY to the plain-language line with the symbol", () => {
    const v = verdictDisplay({ ...base, verdict: "stop", stops: ["THIN_LIQUIDITY"], cautions: [] });
    expect(v.badge).toBe("Can't pay");
    expect(v.tone).toBe("stop");
    expect(v.line).toBe("There isn't enough money in WOJAK's trading pools to swap it safely. Try SOL or USDC instead.");
  });
  it("interpolates {fiat} for THIN_FOR_AMOUNT", () => {
    const v = verdictDisplay({ ...base, verdict: "stop", stops: ["THIN_FOR_AMOUNT"], cautions: [] });
    expect(v.line).toContain("₦15,000");
    expect(v.line).not.toMatch(/\{|\}/);
  });
  it("caution shows 'Careful' with the caution line", () => {
    const v = verdictDisplay({ ...base, verdict: "caution", stops: [], cautions: ["FREEZE_AUTH"] });
    expect(v).toMatchObject({ badge: "Careful", tone: "caution" });
    expect(v.line).toMatch(/freeze accounts/);
  });
  it("NOT_ENOUGH_BALANCE with amounts uses them", () => {
    const v = verdictDisplay({ ...base, symbol: "USDC", verdict: "stop", stops: ["NOT_ENOUGH_BALANCE"], cautions: [], needed: "10.40", have: "2" });
    expect(v).toMatchObject({ badge: "Not enough", line: "You'd need about 10.40 USDC, and you have 2." });
  });
  it("NOT_ENOUGH_BALANCE without amounts never leaks a template token", () => {
    const v = verdictDisplay({ ...base, verdict: "stop", stops: ["NOT_ENOUGH_BALANCE"], cautions: [] });
    expect(v.line).toBe("You don't have enough WOJAK to cover ₦15,000.");
  });
  it("unknown stop code falls back to a friendly line, never the raw code", () => {
    const v = verdictDisplay({ ...base, verdict: "stop", stops: ["SOMETHING_NEW"], cautions: [] });
    expect(v.badge).toBe("Can't pay");
    expect(v.line).not.toContain("SOMETHING_NEW");
  });
  it("unknown caution code shows Careful with no line", () => {
    expect(verdictDisplay({ ...base, verdict: "caution", stops: [], cautions: ["ODD"] })).toEqual({ badge: "Careful", tone: "caution", line: null });
  });
});

describe("errorCopy", () => {
  it("maps known codes", () => {
    expect(errorCopy("UNSAFE_TX")).toMatch(/didn.t pass our safety checks/);
    expect(errorCopy("QUOTE_EXPIRED")).toMatch(/Scan again/);
    expect(errorCopy("VERIFY_MISMATCH")).toMatch(/Please don't pay again/);
    expect(errorCopy("AMOUNT_WEIRD")).toBe("Enter a valid amount.");
  });
  it("falls back to a generic sentence for unknown or missing codes", () => {
    expect(errorCopy("XYZ")).toBe(GENERIC_ERROR);
    expect(errorCopy(undefined)).toBe(GENERIC_ERROR);
  });
});
