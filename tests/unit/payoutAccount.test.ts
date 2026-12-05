import { describe, it, expect } from "vitest";
import { accountFieldState, cleanAccountNumber, maskAccount } from "@/lib/payouts/accountInput";
import { mockResolve, mockAccountName, mockStatusAt, MOCK_COMPLETE_MS, MOCK_PROCESSING_MS } from "@/lib/payouts/mock";
import { DEMO_BANKS, searchBanks } from "@/lib/payouts/banks";
import { parseContact, validBusinessName, initialsOf } from "@/lib/merchants/contact";

describe("account number field states", () => {
  it("walks empty -> typing -> resolving -> verified", () => {
    expect(accountFieldState("", true)).toEqual({ kind: "empty" });
    expect(accountFieldState("012", true)).toEqual({ kind: "typing", digits: "012", remaining: 7 });
    expect(accountFieldState("0123456789", true)).toEqual({ kind: "resolving", digits: "0123456789" });
    expect(accountFieldState("0123456789", true, { digits: "0123456789", status: "verified", accountName: "ADE" }))
      .toEqual({ kind: "verified", digits: "0123456789", accountName: "ADE" });
  });
  it("shows not-found and unavailable for the digits that were checked", () => {
    expect(accountFieldState("0123450000", true, { digits: "0123450000", status: "not_found" }).kind).toBe("not_found");
    expect(accountFieldState("0123459999", true, { digits: "0123459999", status: "unavailable" }).kind).toBe("unavailable");
  });
  it("ignores a stale result for other digits", () => {
    expect(accountFieldState("0123456780", true, { digits: "0123456789", status: "verified", accountName: "X" }).kind).toBe("resolving");
  });
  it("waits for a bank before checking", () => {
    expect(accountFieldState("0123456789", false).kind).toBe("ready");
  });
  it("strips non-digits and caps at 10", () => {
    expect(cleanAccountNumber("01 23-45a6789012")).toBe("0123456789");
    expect(maskAccount("0123454821")).toBe("••4821");
  });
});

describe("demo PAJ account resolve", () => {
  const gtb = "058";
  it("resolves a normal account to a stable name", () => {
    const r = mockResolve(gtb, "0123454821");
    expect(r).toEqual({ ok: true, accountName: mockAccountName("0123454821") });
    expect(mockResolve(gtb, "0123454821")).toEqual(r);
  });
  it("…0000 is not found, …9999 is unavailable, bad bank or digits are invalid", () => {
    expect(mockResolve(gtb, "1234560000")).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(mockResolve(gtb, "1234569999")).toEqual({ ok: false, code: "UNAVAILABLE" });
    expect(mockResolve("000", "1234567890")).toEqual({ ok: false, code: "INVALID" });
    expect(mockResolve(gtb, "12345")).toEqual({ ok: false, code: "INVALID" });
  });
  it("mock payout status moves INIT -> PROCESSING -> COMPLETED with time", () => {
    expect(mockStatusAt(1000, 1000)).toBe("INIT");
    expect(mockStatusAt(1000, 1000 + MOCK_PROCESSING_MS)).toBe("PROCESSING");
    expect(mockStatusAt(1000, 1000 + MOCK_COMPLETE_MS)).toBe("COMPLETED");
  });
});

describe("bank search + contact validation", () => {
  it("searches by name, prefix matches first", () => {
    expect(searchBanks(DEMO_BANKS, "")).toHaveLength(DEMO_BANKS.length);
    expect(searchBanks(DEMO_BANKS, "zen")[0].name).toBe("Zenith Bank");
    expect(searchBanks(DEMO_BANKS, "bank")[0].name.toLowerCase().startsWith("bank")).toBe(false);
    expect(searchBanks(DEMO_BANKS, "nothing-here")).toEqual([]);
  });
  it("accepts emails and Nigerian numbers, normalised", () => {
    expect(parseContact(" Ade@Shop.com ")).toEqual({ kind: "email", value: "ade@shop.com" });
    expect(parseContact("0803 123 4567")).toEqual({ kind: "phone", value: "08031234567" });
    expect(parseContact("+234 803 123 4567")).toEqual({ kind: "phone", value: "08031234567" });
    expect(parseContact("12345")).toBeNull();
    expect(parseContact("not an email")).toBeNull();
  });
  it("validates business names and makes initials", () => {
    expect(validBusinessName("  Adebayo   Gadgets ")).toBe("Adebayo Gadgets");
    expect(validBusinessName("A")).toBeNull();
    expect(initialsOf("Adebayo Gadgets")).toBe("AG");
    expect(initialsOf("")).toBe("AP");
  });
});
