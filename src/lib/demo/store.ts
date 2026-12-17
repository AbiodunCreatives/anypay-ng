import type { PaymentStore } from "@/lib/payments/store/interface";
import type { Payment } from "@/lib/payments/types";
import { decodePayment } from "./token";
import { indexDemoPayment, listDemoPayments, overlayLookup } from "./cookies";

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
    getKV: inner.getKV.bind(inner),
    setKV: inner.setKV.bind(inner),
    delKV: inner.delKV.bind(inner),
    acquireLock: inner.acquireLock.bind(inner),
    _list: listDemoPayments,
  } as PaymentStore;
}
