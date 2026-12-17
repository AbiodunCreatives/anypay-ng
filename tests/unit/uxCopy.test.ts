import { describe, it, expect } from "vitest";
import { errorCopy, GENERIC_ERROR } from "@/lib/payments/errorCopy";

describe("errorCopy", () => {
  it("maps known codes", () => {
    expect(errorCopy("ALREADY_PAID")).toBe("This payment is already complete.");
    expect(errorCopy("MERCHANT_NOT_READY")).toBe("The merchant wallet isn't set up to receive USDC yet.");
    expect(errorCopy("PAYMENT_EXPIRED")).toBeTypeOf("string");
  });

  it("falls back to a generic sentence for unknown or missing codes", () => {
    expect(errorCopy("XYZ")).toBe(GENERIC_ERROR);
    expect(errorCopy(undefined)).toBe(GENERIC_ERROR);
  });
});
