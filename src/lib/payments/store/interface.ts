import type { Payment } from "../types";

export interface PaymentStore {
  getPayment(id: string): Promise<Payment | null>;
  setPayment(payment: Payment): Promise<void>;
  getByIdempotencyKey(key: string): Promise<Payment | null>;

  // Generic key/value: merchants, sessions, one-time codes, per-merchant payment index.
  getKV<T>(key: string): Promise<T | null>;
  setKV<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  delKV(key: string): Promise<void>;

  acquireLock(paymentId: string, ttlMs?: number): Promise<() => Promise<void>>;
}
