/**
 * Payment state machine — pure module, no I/O.
 *
 * PAJ-based flow:
 *   created → awaiting_payment (offramp order created, QR shown)
 *           → confirmed (PAJ webhook: COMPLETED)
 *           → failed    (PAJ webhook: ERROR)
 *           → expired   (TTL passed before any deposit)
 */

export const PAYMENT_STATUS = [
  "created",
  "awaiting_payment",
  "confirmed",
  "failed",
  "expired",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUS)[number];

export const PAYMENT_EVENTS = [
  "ORDER_CREATED",   // offramp order created; show QR
  "PAJ_COMPLETED",   // PAJ webhook: COMPLETED
  "PAJ_ERROR",       // PAJ webhook: ERROR
  "TTL_PASSED",
] as const;

export type PaymentEvent = (typeof PAYMENT_EVENTS)[number];

export const TERMINAL_STATES: ReadonlySet<PaymentStatus> = new Set([
  "confirmed",
  "expired",
  "failed",
]);

const TABLE: Partial<Record<PaymentStatus, Partial<Record<PaymentEvent, PaymentStatus>>>> = {
  created: {
    ORDER_CREATED: "awaiting_payment",
    TTL_PASSED: "expired",
  },
  awaiting_payment: {
    PAJ_COMPLETED: "confirmed",
    PAJ_ERROR: "failed",
    TTL_PASSED: "expired",
  },
  confirmed: {},
  failed: {},
  expired: {},
};

export class IllegalTransitionError extends Error {
  constructor(
    public readonly from: PaymentStatus,
    public readonly event: PaymentEvent,
  ) {
    super(`Illegal transition: ${from} + ${event}`);
    this.name = "IllegalTransitionError";
  }
}

export function transition(state: PaymentStatus, event: PaymentEvent): PaymentStatus {
  if (TERMINAL_STATES.has(state)) throw new IllegalTransitionError(state, event);
  const next = TABLE[state]?.[event];
  if (next === undefined) throw new IllegalTransitionError(state, event);
  return next;
}

export function isTerminal(state: PaymentStatus): boolean {
  return TERMINAL_STATES.has(state);
}
