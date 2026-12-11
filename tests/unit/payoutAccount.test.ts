import { describe, it, expect } from "vitest";
import { accountFieldState, cleanAccountNumber, maskAccount } from "@/lib/payouts/accountInput";
import { searchBanks } from "@/lib/payouts/banks";
import { mapPajStatus } from "@/lib/payouts/paj";

// Test-only bank list (production banks come from PAJ GET /bank).
const BANKS = [
  { code: "044", name: "Access Bank" }, { code: "058", name: "Guaranty Trust Bank" }, { code: "057", name: "Zenith Bank" },
  { code: "035", name: "Wema Bank" }, { code: "50211", name: "Kuda Microfinance Bank" },
];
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

describe("PAJ status mapping", () => {
  it("maps PAJ statuses onto INIT / PROCESSING / COMPLETED / ERROR", () => {
    expect(mapPajStatus("INIT")).toBe("INIT");
    expect(mapPajStatus("PAID")).toBe("PROCESSING");
    expect(mapPajStatus("PROCESSING")).toBe("PROCESSING");
    expect(mapPajStatus("COMPLETED")).toBe("COMPLETED");
    expect(mapPajStatus("ERROR")).toBe("ERROR");
  });
});

describe("bank search + contact validation", () => {
  it("searches by name, prefix matches first", () => {
    expect(searchBanks(BANKS, "")).toHaveLength(BANKS.length);
    expect(searchBanks(BANKS, "zen")[0].name).toBe("Zenith Bank");
    expect(searchBanks(BANKS, "bank")[0].name.toLowerCase().startsWith("bank")).toBe(false);
    expect(searchBanks(BANKS, "nothing-here")).toEqual([]);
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
