import type { PaymentStore } from "@/lib/payments/store/interface";
import type { Payment, Attempt } from "@/lib/payments/types";
import { decodePayment } from "./token";
import { indexDemoPayment, listDemoPayments, overlayLookup } from "./cookies";

/** Wraps any store so signed demo payment ids resolve without Redis, and new payments are indexed in a cookie. */
export function wrapDemoStore(inner: PaymentStore): PaymentStore {
  return {
    async getPayment(id: string): Promise<Payment | null> {
      return (await overlayLookup(id)) ?? decodePayment(id) ?? inner.getPayment(id);
    },
    async setPayment(payment: Payment): Promise<void> {
      await indexDemoPayment(payment.id);
      await inner.setPayment(payment);
    },
    async getByIdempotencyKey(key: string) { return inner.getByIdempotencyKey(key); },
    async getAttempt(id: string): Promise<Attempt | null> { return inner.getAttempt(id); },
    async setAttempt(attempt: Attempt): Promise<void> { return inner.setAttempt(attempt); },
    getKV: inner.getKV.bind(inner),
    setKV: inner.setKV.bind(inner),
    delKV: inner.delKV.bind(inner),
    acquireLock: inner.acquireLock.bind(inner),
    // used by listMerchantPayments fallback
    _list: listDemoPayments,
  } as PaymentStore;
}
