import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { toPublicPayment } from "@/lib/payments/service";
import { isDemoPayouts } from "@/lib/payouts";
import type { Merchant } from "@/lib/merchants/types";
import { env } from "@/config/env";
import { CheckoutClient } from "./CheckoutClient";

export default async function PayPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) notFound();

  const merchant = payment.merchantId
    ? await store.getKV<Merchant>(`merchant:${payment.merchantId}`)
    : null;
  const merchantName = merchant?.businessName ?? payment.demoMerchantName ?? env.MERCHANT_NAME;

  return (
    <CheckoutClient
      payment={toPublicPayment(payment, merchantName, isDemoPayouts())}
      merchantName={merchantName}
    />
  );
}
