import type { Payment, Attempt } from "../types";

export interface PaymentStore {
  // Payments
  getPayment(id: string): Promise<Payment | null>;
  setPayment(payment: Payment): Promise<void>;
  getByIdempotencyKey(key: string): Promise<Payment | null>;

  // Attempts
  getAttempt(id: string): Promise<Attempt | null>;
  setAttempt(attempt: Attempt): Promise<void>;

  // Small generic key/value (merchants, sessions, one-time codes, per-merchant payment index).
  getKV<T>(key: string): Promise<T | null>;
  setKV<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  delKV(key: string): Promise<void>;
  /** Atomic set-if-absent. Returns true when this call created the key. */
  setKVIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean>;

  /**
   * Acquire a mutex lock for a payment to prevent concurrent state transitions.
   * Returns a release function. Throws if the lock cannot be acquired within the timeout.
   */
  acquireLock(paymentId: string, ttlMs?: number): Promise<() => Promise<void>>;
}
