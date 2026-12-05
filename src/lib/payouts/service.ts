import "server-only";
import { getStore } from "@/lib/payments/store";
import { getPayouts } from "./index";
import type { Payment } from "@/lib/payments/types";
import type { Merchant } from "@/lib/merchants/types";

/**
 * Creates the naira payout order the first time a merchant payment is seen as confirmed, then refreshes its status.
 * Mock mode only simulates (no money moves). The real PAJ path will create the order at quote time instead,
 * so the USDC lands at PAJ's deposit address; see docs/HANDOFF.md.
 */
export async function refreshPayout(payment: Payment): Promise<Payment> {
  if (payment.status !== "confirmed" || !payment.merchantId) return payment;
  const store = await getStore();
  const payouts = getPayouts();
  const now = Date.now();

  if (!payment.payout) {
    const merchant = await store.getKV<Merchant>(`merchant:${payment.merchantId}`);
    if (!merchant?.bankCode || !merchant.accountNumber) return payment;
    try {
      const order = await payouts.createOfframpOrder({
        referenceId: payment.id, bankCode: merchant.bankCode, accountNumber: merchant.accountNumber, fiatAmount: payment.fiatAmount,
      });
      payment = {
        ...payment,
        paidAt: payment.paidAt ?? now,
        payout: {
          mode: payouts.mode, orderId: order.orderId, status: order.status, bankName: merchant.bankName ?? "Bank",
          accountLast4: merchant.accountNumber.slice(-4), accountName: order.accountName, createdAt: now, updatedAt: now,
        },
      };
      await store.setPayment(payment);
    } catch {
      return payment;
    }
  }

  const rec = payment.payout!;
  if (rec.status === "COMPLETED" || rec.status === "ERROR") return payment;
  const next = await payouts.getOrderStatus(rec, now);
  if (next !== rec.status) {
    payment = { ...payment, payout: { ...rec, status: next, updatedAt: now } };
    await store.setPayment(payment);
  }
  return payment;
}
