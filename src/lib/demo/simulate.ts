import "server-only";
import { getStore } from "@/lib/payments/store";
import type { Payment } from "@/lib/payments/types";
import { compactPayment, inflatePayment, isHostedDemo, signPayment } from "./token";
import { overlayDemoPayment } from "./cookies";

/** Marks a hosted-demo payment as paid, with a simulated naira payout. Encodes the new state in a fresh signed id. */
export async function simulateDemoPayment(id: string): Promise<Payment> {
  if (!isHostedDemo()) throw new Error("NOT_DEMO");
  const store = await getStore();
  const payment = await store.getPayment(id);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  if (payment.status === "expired") throw new Error("PAYMENT_EXPIRED");
  if (payment.status === "confirmed" && payment.payout?.status === "COMPLETED") return payment;
  const now = Date.now();
  const updated: Payment = {
    ...payment,
    status: "confirmed",
    paidAt: now,
    paidSignature: "demo-simulated",
    payout: payment.payout?.status === "COMPLETED"
      ? payment.payout
      : {
          mode: "mock",
          orderId: "demo-payout",
          status: "COMPLETED",
          bankName: payment.payout?.bankName ?? payment.bankName ?? "Bank",
          accountLast4: payment.payout?.accountLast4 ?? payment.accountLast4 ?? "••••",
          accountName: payment.payout?.accountName ?? payment.demoMerchantName ?? "Merchant",
          createdAt: now,
          updatedAt: now,
        },
  };
  const nextId = signPayment(updated, updated.demoMerchantName);
  const signed = inflatePayment(nextId, compactPayment(updated, updated.demoMerchantName));
  await overlayDemoPayment(id, signed);
  await store.setPayment(signed);
  return signed;
}
