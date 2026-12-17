import "server-only";
import { getStore } from "@/lib/payments/store";
import type { Payment } from "@/lib/payments/types";
import { compactPayment, inflatePayment, isHostedDemo, signPayment } from "./token";
import { overlayDemoPayment } from "./cookies";

/** Marks a hosted-demo payment as confirmed with a simulated PAJ order completion. */
export async function simulateDemoPayment(id: string): Promise<Payment> {
  if (!isHostedDemo()) throw new Error("NOT_DEMO");
  const store = await getStore();
  const payment = await store.getPayment(id);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  if (payment.status === "expired") throw new Error("PAYMENT_EXPIRED");
  if (payment.status === "confirmed" && payment.pajOrder?.status === "COMPLETED") return payment;

  const now = Date.now();
  const updated: Payment = {
    ...payment,
    status: "confirmed",
    paidAt: now,
    pajOrder: payment.pajOrder?.status === "COMPLETED"
      ? payment.pajOrder
      : {
          orderId: "demo-payout",
          depositAddress: "DEMO",
          mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          tokenAmount: "0",
          decimals: 6,
          symbol: "USDC",
          fiatAmount: payment.fiatAmount,
          status: "COMPLETED",
          bankName: payment.pajOrder?.bankName ?? payment.bankName ?? "Bank",
          accountLast4: payment.pajOrder?.accountLast4 ?? payment.accountLast4 ?? "••••",
          accountName: payment.pajOrder?.accountName ?? payment.demoMerchantName ?? "Merchant",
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
