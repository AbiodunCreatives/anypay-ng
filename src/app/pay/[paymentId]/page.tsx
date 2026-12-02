import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { toPublicPayment } from "@/lib/payments/service";
import { env } from "@/config/env";
import { CheckoutClient } from "./CheckoutClient";

export default async function PayPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) notFound();

  return (
    <CheckoutClient
      payment={toPublicPayment(payment)}
      merchantName={env.MERCHANT_NAME}
      cluster={env.SOLANA_CLUSTER}
    />
  );
}
