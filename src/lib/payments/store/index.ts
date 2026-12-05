import "server-only";
import type { PaymentStore } from "./interface";

let _store: PaymentStore | null = null;

export async function getStore(): Promise<PaymentStore> {
  if (_store) return _store;


  const mode = process.env.PAYMENTS_STORE ?? "file";

  if (mode === "redis") {
    const { RedisStore } = await import("./redis");
    _store = new RedisStore();
  } else if (mode === "memory") {
    const { MemoryStore } = await import("./memory");
    _store = new MemoryStore();
  } else {
    const { FileStore } = await import("./file");
    _store = new FileStore();
  }

  const { isHostedDemo } = await import("@/lib/demo/token");
  if (isHostedDemo()) {
    const { wrapDemoStore } = await import("@/lib/demo/store");
    _store = wrapDemoStore(_store);
  }
  return _store;
}

export type { PaymentStore } from "./interface";
