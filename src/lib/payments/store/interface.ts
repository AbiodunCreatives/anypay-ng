import type { Payment, Attempt } from "../types";

export interface PaymentStore {
  // Payments
  getPayment(id: string): Promise<Payment | null>;
  setPayment(payment: Payment): Promise<void>;
  getByIdempotencyKey(key: string): Promise<Payment | null>;

  // Attempts
  getAttempt(id: string): Promise<Attempt | null>;
  setAttempt(attempt: Attempt): Promise<void>;

  /**
   * Acquire a mutex lock for a payment to prevent concurrent state transitions.
   * Returns a release function. Throws if the lock cannot be acquired within the timeout.
   */
  acquireLock(paymentId: string, ttlMs?: number): Promise<() => Promise<void>>;
}
