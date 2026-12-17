import { describe, it, expect } from "vitest";
import { transition, isTerminal, IllegalTransitionError, PAYMENT_STATUS, PAYMENT_EVENTS } from "@/lib/payments/stateMachine";

describe("PAJ payment state machine", () => {
  it("legal transitions succeed", () => {
    expect(transition("created", "ORDER_CREATED")).toBe("awaiting_payment");
    expect(transition("created", "TTL_PASSED")).toBe("expired");
    expect(transition("awaiting_payment", "PAJ_COMPLETED")).toBe("confirmed");
    expect(transition("awaiting_payment", "PAJ_ERROR")).toBe("failed");
    expect(transition("awaiting_payment", "TTL_PASSED")).toBe("expired");
  });

  it("illegal transitions throw IllegalTransitionError", () => {
    expect(() => transition("confirmed", "ORDER_CREATED")).toThrow(IllegalTransitionError);
    expect(() => transition("expired", "PAJ_COMPLETED")).toThrow(IllegalTransitionError);
    expect(() => transition("failed", "PAJ_COMPLETED")).toThrow(IllegalTransitionError);
    expect(() => transition("created", "PAJ_COMPLETED")).toThrow(IllegalTransitionError);
  });

  it("terminal states: confirmed, failed, expired", () => {
    expect(isTerminal("confirmed")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
    expect(isTerminal("expired")).toBe(true);
    expect(isTerminal("created")).toBe(false);
    expect(isTerminal("awaiting_payment")).toBe(false);
  });

  it("all statuses and events are defined", () => {
    expect(PAYMENT_STATUS).toContain("created");
    expect(PAYMENT_STATUS).toContain("awaiting_payment");
    expect(PAYMENT_STATUS).toContain("confirmed");
    expect(PAYMENT_STATUS).toContain("failed");
    expect(PAYMENT_STATUS).toContain("expired");
    expect(PAYMENT_EVENTS).toContain("ORDER_CREATED");
    expect(PAYMENT_EVENTS).toContain("PAJ_COMPLETED");
    expect(PAYMENT_EVENTS).toContain("PAJ_ERROR");
    expect(PAYMENT_EVENTS).toContain("TTL_PASSED");
  });
});
