import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { toPublicPayment } from "@/lib/payments/service";
import { refreshPayout } from "@/lib/payouts/service";
import type { Merchant } from "@/lib/merchants/types";
import { CheckoutClient } from "./CheckoutClient";

export default async function PayPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) notFound();

  const merchant = payment.merchantId ? await store.getKV<Merchant>(`merchant:${payment.merchantId}`) : null;
  const merchantName = merchant?.businessName ?? payment.merchantName ?? "Rempa merchant";
  const settled = await refreshPayout(payment);

  return (
    <CheckoutClient
      payment={toPublicPayment(settled, merchantName)}
      merchantName={merchantName}
    />
  );
}
