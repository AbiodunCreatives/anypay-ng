import type { PaymentStore } from "./interface";
import type { Payment, Attempt } from "../types";

/**
 * In-memory store for tests. Not safe for concurrent use across processes.
 */
export class MemoryStore implements PaymentStore {
  private payments = new Map<string, Payment>();
  private attempts = new Map<string, Attempt>();
  private byIdempotency = new Map<string, string>(); // key -> paymentId
  private locks = new Map<string, { resolve: () => void; promise: Promise<void> }>();

  async getPayment(id: string): Promise<Payment | null> {
    return this.payments.get(id) ?? null;
  }

  async setPayment(payment: Payment): Promise<void> {
    this.payments.set(payment.id, payment);
    if (payment.idempotencyKey) {
      this.byIdempotency.set(payment.idempotencyKey, payment.id);
    }
  }

  async getByIdempotencyKey(key: string): Promise<Payment | null> {
    const id = this.byIdempotency.get(key);
    if (!id) return null;
    return this.payments.get(id) ?? null;
  }

  async getAttempt(id: string): Promise<Attempt | null> {
    return this.attempts.get(id) ?? null;
  }

  async setAttempt(attempt: Attempt): Promise<void> {
    this.attempts.set(attempt.id, attempt);
  }

  private kv = new Map<string, { value: unknown; exp: number | null }>();

  async getKV<T>(key: string): Promise<T | null> {
    const e = this.kv.get(key);
    if (!e) return null;
    if (e.exp !== null && e.exp < Date.now()) { this.kv.delete(key); return null; }
    return e.value as T;
  }

  async setKV<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    this.kv.set(key, { value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
  }

  async delKV(key: string): Promise<void> {
    this.kv.delete(key);
  }

  async setKVIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean> {
    if ((await this.getKV(key)) !== null) return false;
    await this.setKV(key, value, ttlSeconds);
    return true;
  }

  async acquireLock(paymentId: string, ttlMs = 15_000): Promise<() => Promise<void>> {
    const start = Date.now();
    while (this.locks.has(paymentId)) {
      if (Date.now() - start > ttlMs) throw new Error(`LOCK_TIMEOUT:${paymentId}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    let releaseFn!: () => void;
    const promise = new Promise<void>((r) => { releaseFn = r; });
    this.locks.set(paymentId, { resolve: releaseFn, promise });
    return async () => {
      this.locks.delete(paymentId);
      releaseFn();
    };
  }

  /** Test helper: clear all state */
  clear() {
    this.payments.clear();
    this.attempts.clear();
    this.byIdempotency.clear();
    this.locks.clear();
    this.kv.clear();
  }
}
