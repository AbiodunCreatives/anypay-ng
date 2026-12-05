import { describe, it, expect } from "vitest";
import { applyKey, formatTyped, toAmount, overLimit, KEY_ROWS, type Key } from "@/lib/ui/keypad";

const type = (keys: Key[], start = "") => keys.reduce((v, k) => applyKey(v, k), start);

describe("naira keypad", () => {
  it("is a 3x4 grid: digits, a decimal point, zero, delete", () => {
    expect(KEY_ROWS).toHaveLength(4);
    expect(KEY_ROWS.every((r) => r.length === 3)).toBe(true);
    expect(KEY_ROWS.flat().sort()).toEqual([".", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "back"].sort());
  });
  it("types digits and deletes", () => {
    expect(type(["1", "5", "0", "0", "0"])).toBe("15000");
    expect(type(["back"], "15000")).toBe("1500");
    expect(applyKey("", "back")).toBe("");
  });
  it("never allows a leading zero run", () => {
    expect(type(["0", "0", "0"])).toBe("0");
    expect(type(["0", "7"])).toBe("7");
  });
  it("handles the decimal point: one only, '.' first becomes '0.', max 2 decimals", () => {
    expect(type(["."])).toBe("0.");
    expect(type(["1", ".", "5", "."])).toBe("1.5");
    expect(type(["1", ".", "2", "5", "9"])).toBe("1.25");
  });
  it("caps the whole part at 9 digits", () => {
    expect(type(Array(12).fill("9") as Key[])).toBe("999999999");
  });
  it("formats with thousands separators while typing", () => {
    expect(formatTyped("")).toBe("0");
    expect(formatTyped("15000")).toBe("15,000");
    expect(formatTyped("1234567.5")).toBe("1,234,567.5");
    expect(formatTyped("15000.")).toBe("15,000.");
  });
  it("turns the typed value into an API amount, or null when not payable", () => {
    expect(toAmount("15000")).toBe("15000");
    expect(toAmount("15000.")).toBe("15000");
    expect(toAmount("0.50")).toBe("0.50");
    expect(toAmount("")).toBeNull();
    expect(toAmount("0")).toBeNull();
    expect(toAmount("0.")).toBeNull();
    expect(toAmount("300000")).toBe("300000");
    expect(toAmount("300001")).toBeNull();
    expect(toAmount("1.234")).toBeNull();
  });
  it("flags amounts over the limit so the UI can say why", () => {
    expect(overLimit("300001")).toBe(true);
    expect(overLimit("300000")).toBe(false);
    expect(overLimit("")).toBe(false);
  });
});
