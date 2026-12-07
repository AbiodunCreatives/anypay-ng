/**
 * Payment state machine — pure module, no I/O.
 * All state transitions go through transition() so invariants are enforced in one place.
 */

export const PAYMENT_STATUS = [
  "created",
  "quoting",
  "liquidity_check",
  "awaiting_signature",
  "submitted",
  "confirmed",
  "failed",
  "expired",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUS)[number];

export const PAYMENT_EVENTS = [
  "START_ATTEMPT",
  "QUOTE_OK",
  "QUOTE_FAIL",
  "LIQ_PASS",
  "LIQ_STOP",
  "REFERENCE_FOUND", // the shopper's wallet submitted the tx itself; the server found it by its reference key
  "QUOTE_EXPIRED",
  "QUOTE_REPLACED", // a new scan (other token, other wallet) replaced an unsigned quote
  "CONFIRMED_VERIFIED",
  "TX_ERROR",
  "TTL_PASSED",
] as const;

export type PaymentEvent = (typeof PAYMENT_EVENTS)[number];

/** Terminal states can never transition. */
export const TERMINAL_STATES: ReadonlySet<PaymentStatus> = new Set(["confirmed", "expired"]);

/** States where a TTL_PASSED event moves to expired. submitted is excluded intentionally. */
const TTL_EXPIRABLE: ReadonlySet<PaymentStatus> = new Set([
  "created",
  "quoting",
  "liquidity_check",
  "awaiting_signature",
  "failed",
]);

/**
 * Transition table: [from][event] -> to
 * undefined means the transition is illegal.
 */
const TABLE: Partial<Record<PaymentStatus, Partial<Record<PaymentEvent, PaymentStatus>>>> = {
  created: {
    START_ATTEMPT: "quoting",
    REFERENCE_FOUND: "submitted", // a replaced quote's tx was signed and landed anyway
    TTL_PASSED: "expired",
  },
  quoting: {
    QUOTE_OK: "liquidity_check",
    QUOTE_FAIL: "created", // shopper can pick another token
    TTL_PASSED: "expired",
  },
  liquidity_check: {
    LIQ_PASS: "awaiting_signature",
    LIQ_STOP: "created", // shopper can pick another token
    TTL_PASSED: "expired",
  },
  awaiting_signature: {
    REFERENCE_FOUND: "submitted",
    QUOTE_EXPIRED: "created",
    QUOTE_REPLACED: "created",
    TTL_PASSED: "expired",
  },
  submitted: {
    CONFIRMED_VERIFIED: "confirmed",
    TX_ERROR: "failed",
    // TTL_PASSED is intentionally NOT here — submitted must resolve first
  },
  failed: {
    START_ATTEMPT: "quoting", // retry allowed
    REFERENCE_FOUND: "submitted", // an older quote's tx landed after a failure
    TTL_PASSED: "expired",
  },
  confirmed: {}, // terminal
  expired: {}, // terminal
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

/**
 * Returns the next state for a given state + event.
 * Throws IllegalTransitionError if the transition is not allowed.
 *
 * Guards (not expired, etc.) are the caller's responsibility — this only enforces the table.
 */
export function transition(state: PaymentStatus, event: PaymentEvent): PaymentStatus {
  if (TERMINAL_STATES.has(state)) {
    throw new IllegalTransitionError(state, event);
  }
  const next = TABLE[state]?.[event];
  if (next === undefined) {
    throw new IllegalTransitionError(state, event);
  }
  return next;
}

/**
 * Returns whether the given state can be expired by TTL.
 * submitted is never TTL-expired — resolve the signature first.
 */
export function isExpirable(state: PaymentStatus): boolean {
  return TTL_EXPIRABLE.has(state);
}

/**
 * Returns whether a payment in this state is in a terminal state.
 */
export function isTerminal(state: PaymentStatus): boolean {
  return TERMINAL_STATES.has(state);
}

/**
 * Returns whether a payment in this state can accept a new attempt.
 */
export function canStartAttempt(state: PaymentStatus): boolean {
  return state === "created" || state === "failed";
}
