import "server-only";
import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { PaymentStore } from "./interface";
import type { Payment, Attempt } from "../types";

export class RedisStore implements PaymentStore {
  private redis: Redis;

  constructor() {
    if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
      throw new Error("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set: Rempa stores merchants, payments, sign-in codes and sessions in Upstash Redis");
    }
    this.redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
  }

  async getPayment(id: string): Promise<Payment | null> {
    return this.redis.get<Payment>(`payment:${id}`);
  }

  async setPayment(payment: Payment): Promise<void> {
    const ttlSeconds = Math.ceil((payment.expiresAt - Date.now()) / 1000) + 86400; // keep 1d after expiry
    await this.redis.set(`payment:${payment.id}`, payment, { ex: Math.max(ttlSeconds, 86400) });
    if (payment.idempotencyKey) {
      await this.redis.set(`idem:${payment.idempotencyKey}`, payment.id, { ex: 86400 * 7 });
    }
  }

  async getByIdempotencyKey(key: string): Promise<Payment | null> {
    const id = await this.redis.get<string>(`idem:${key}`);
    if (!id) return null;
    return this.getPayment(id);
  }

  async getAttempt(id: string): Promise<Attempt | null> {
    return this.redis.get<Attempt>(`attempt:${id}`);
  }

  async setAttempt(attempt: Attempt): Promise<void> {
    await this.redis.set(`attempt:${attempt.id}`, attempt, { ex: 86400 * 2 });
  }

  async getKV<T>(key: string): Promise<T | null> {
    return this.redis.get<T>(`kv:${key}`);
  }

  async setKV<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) await this.redis.set(`kv:${key}`, value, { ex: ttlSeconds });
    else await this.redis.set(`kv:${key}`, value);
  }

  async delKV(key: string): Promise<void> {
    await this.redis.del(`kv:${key}`);
  }

  async setKVIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean> {
    const r = await this.redis.set(`kv:${key}`, value, { nx: true, ex: ttlSeconds });
    return r === "OK";
  }

  async acquireLock(paymentId: string, ttlMs = 15_000): Promise<() => Promise<void>> {
    const key = `lock:${paymentId}`;
    const ttlSeconds = Math.ceil(ttlMs / 1000);
    const start = Date.now();

    while (true) {
      const owner = randomUUID();
      const result = await this.redis.set(key, owner, { nx: true, ex: ttlSeconds });
      if (result === "OK") {
        // Release only our own lock: if it expired and someone else holds it now, leave theirs alone.
        return async () => {
          await this.redis.eval(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
            [key], [owner],
          );
        };
      }
      if (Date.now() - start > ttlMs) {
        throw new Error(`LOCK_TIMEOUT:${paymentId}`);
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}
