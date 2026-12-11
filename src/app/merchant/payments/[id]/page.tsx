import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { toPublicPayment } from "@/lib/payments/service";
import { refreshPayout } from "@/lib/payouts/service";
import { requireMerchantPage } from "@/lib/merchants/page";
import { env } from "@/config/env";
import { solanaPayUrl } from "@/lib/solanaPay/messages";
import { PaymentDetail } from "./PaymentDetail";

export default async function MerchantPaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const merchant = await requireMerchantPage();
  const stored = await (await getStore()).getPayment(id);
  if (!stored || stored.merchantId !== merchant.id) notFound();
  const payment = await refreshPayout(stored);
  return (
    <PaymentDetail
      payment={toPublicPayment(payment, merchant.businessName)}
      url={`${env.APP_ORIGIN.replace(/\/$/, "")}/pay/${payment.id}`}
      // Same Solana Pay transaction request the checkout page encodes (USDC by default), so the wallet scanner acts on it.
      qrValue={solanaPayUrl(env.APP_ORIGIN, payment.id, env.USDC_MINT)}
      businessName={merchant.businessName}
      bank={merchant.bankName ? { name: merchant.bankName, last4: (merchant.accountNumber ?? "").slice(-4) } : null}
    />
  );
}
