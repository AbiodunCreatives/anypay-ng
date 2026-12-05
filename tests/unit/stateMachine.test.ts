import { describe, it, expect } from "vitest";
import {
  transition,
  IllegalTransitionError,
  isExpirable,
  isTerminal,
  canStartAttempt,
  type PaymentStatus,
  type PaymentEvent,
} from "@/lib/payments/stateMachine";

// Every legal transition from the table
const LEGAL: [PaymentStatus, PaymentEvent, PaymentStatus][] = [
  ["created", "START_ATTEMPT", "quoting"],
  ["created", "TTL_PASSED", "expired"],
  ["created", "REFERENCE_FOUND", "submitted"],
  ["quoting", "QUOTE_OK", "liquidity_check"],
  ["quoting", "QUOTE_FAIL", "created"],
  ["quoting", "TTL_PASSED", "expired"],
  ["liquidity_check", "LIQ_PASS", "awaiting_signature"],
  ["liquidity_check", "LIQ_STOP", "created"],
  ["liquidity_check", "TTL_PASSED", "expired"],
  ["awaiting_signature", "REFERENCE_FOUND", "submitted"],
  ["awaiting_signature", "QUOTE_EXPIRED", "created"],
  ["awaiting_signature", "QUOTE_REPLACED", "created"],
  ["awaiting_signature", "TTL_PASSED", "expired"],
  ["submitted", "CONFIRMED_VERIFIED", "confirmed"],
  ["submitted", "TX_ERROR", "failed"],
  ["failed", "START_ATTEMPT", "quoting"],
  ["failed", "REFERENCE_FOUND", "submitted"],
  ["failed", "TTL_PASSED", "expired"],
];

// Illegal transitions that must throw
const ILLEGAL: [PaymentStatus, PaymentEvent][] = [
  ["confirmed", "START_ATTEMPT"],
  ["confirmed", "TTL_PASSED"],
  ["expired", "START_ATTEMPT"],
  ["expired", "TTL_PASSED"],
  ["submitted", "TTL_PASSED"], // critical: submitted is never TTL-expired
  ["submitted", "START_ATTEMPT"],
  ["created", "CONFIRMED_VERIFIED"],
  ["created", "TX_ERROR"],
  ["quoting", "REFERENCE_FOUND"],
  ["quoting", "CONFIRMED_VERIFIED"],
  ["liquidity_check", "REFERENCE_FOUND"],
  ["awaiting_signature", "TX_ERROR"],
  ["awaiting_signature", "CONFIRMED_VERIFIED"],
  ["failed", "CONFIRMED_VERIFIED"],
  ["failed", "TX_ERROR"],
  ["submitted", "REFERENCE_FOUND"],
  ["confirmed", "REFERENCE_FOUND"],
  ["expired", "REFERENCE_FOUND"],
];

describe("stateMachine.transition()", () => {
  it.each(LEGAL)("legal: %s + %s => %s", (from, event, expected) => {
    expect(transition(from, event)).toBe(expected);
  });

  it.each(ILLEGAL)("illegal: %s + %s throws", (from, event) => {
    expect(() => transition(from, event)).toThrow(IllegalTransitionError);
  });
});

describe("stateMachine helpers", () => {
  it("isExpirable: returns true for all non-submitted, non-terminal, non-confirmed states", () => {
    expect(isExpirable("created")).toBe(true);
    expect(isExpirable("quoting")).toBe(true);
    expect(isExpirable("liquidity_check")).toBe(true);
    expect(isExpirable("awaiting_signature")).toBe(true);
    expect(isExpirable("failed")).toBe(true);
    expect(isExpirable("submitted")).toBe(false); // critical
    expect(isExpirable("confirmed")).toBe(false);
    expect(isExpirable("expired")).toBe(false);
  });

  it("isTerminal: confirmed and expired are terminal", () => {
    expect(isTerminal("confirmed")).toBe(true);
    expect(isTerminal("expired")).toBe(true);
    expect(isTerminal("failed")).toBe(false);
    expect(isTerminal("submitted")).toBe(false);
  });

  it("canStartAttempt: only created and failed", () => {
    expect(canStartAttempt("created")).toBe(true);
    expect(canStartAttempt("failed")).toBe(true);
    expect(canStartAttempt("submitted")).toBe(false);
    expect(canStartAttempt("confirmed")).toBe(false);
    expect(canStartAttempt("expired")).toBe(false);
    expect(canStartAttempt("quoting")).toBe(false);
  });
});
