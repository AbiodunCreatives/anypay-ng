import "server-only";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { PaymentStore } from "./interface";
import type { Payment, Attempt } from "../types";

const DATA_DIR = join(process.cwd(), ".data");

async function ensureDir() {
  await mkdir(DATA_DIR, { recursive: true });
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const raw = await readFile(path, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJson(path: string, data: unknown): Promise<void> {
  await ensureDir();
  await writeFile(path, JSON.stringify(data, null, 2), "utf-8");
}

// Simple in-process mutex: the file store is for single-process local dev only (never on Vercel).
const mutexes = new Map<string, Promise<void>>();

export class FileStore implements PaymentStore {
  async getPayment(id: string): Promise<Payment | null> {
    return readJson<Payment>(join(DATA_DIR, `payment-${id}.json`));
  }

  async setPayment(payment: Payment): Promise<void> {
    await writeJson(join(DATA_DIR, `payment-${payment.id}.json`), payment);
    if (payment.idempotencyKey) {
      await writeJson(join(DATA_DIR, `idem-${payment.idempotencyKey}.json`), { id: payment.id });
    }
  }

  async getByIdempotencyKey(key: string): Promise<Payment | null> {
    const ref = await readJson<{ id: string }>(join(DATA_DIR, `idem-${key}.json`));
    if (!ref) return null;
    return this.getPayment(ref.id);
  }

  async getAttempt(id: string): Promise<Attempt | null> {
    return readJson<Attempt>(join(DATA_DIR, `attempt-${id}.json`));
  }

  async setAttempt(attempt: Attempt): Promise<void> {
    await writeJson(join(DATA_DIR, `attempt-${attempt.id}.json`), attempt);
  }

  private kvPath(key: string): string {
    return join(DATA_DIR, `kv-${createHash("sha256").update(key).digest("hex").slice(0, 40)}.json`);
  }

  async getKV<T>(key: string): Promise<T | null> {
    const e = await readJson<{ value: T; exp: number | null }>(this.kvPath(key));
    if (!e) return null;
    if (e.exp !== null && e.exp < Date.now()) return null;
    return e.value;
  }

  async setKV<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await writeJson(this.kvPath(key), { value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
  }

  async delKV(key: string): Promise<void> {
    await rm(this.kvPath(key), { force: true });
  }

  /** Single-process only (local dev): check-then-set is not atomic across processes. */
  async setKVIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean> {
    if ((await this.getKV(key)) !== null) return false;
    await this.setKV(key, value, ttlSeconds);
    return true;
  }

  async acquireLock(paymentId: string, ttlMs = 15_000): Promise<() => Promise<void>> {
    const start = Date.now();
    while (mutexes.has(paymentId)) {
      if (Date.now() - start > ttlMs) throw new Error(`LOCK_TIMEOUT:${paymentId}`);
      await mutexes.get(paymentId);
    }
    let releaseFn!: () => void;
    const promise = new Promise<void>((r) => { releaseFn = r; });
    mutexes.set(paymentId, promise);
    return async () => {
      mutexes.delete(paymentId);
      releaseFn();
    };
  }
}
