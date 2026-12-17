import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { env } from "@/config/env";
import type { Merchant } from "@/lib/merchants/types";
import { Attribution } from "@/components/Attribution";
import { AppShell } from "@/components/AppShell";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { formatFull, formatReference } from "@/lib/ui/format";
import { ReceiptActions } from "./ReceiptActions";
import s from "@/components/ui.module.css";

export default async function ReceiptPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment || payment.status !== "confirmed") notFound();

  const merchant = payment.merchantId ? await store.getKV<Merchant>(`merchant:${payment.merchantId}`) : null;
  const merchantName = merchant?.businessName ?? payment.demoMerchantName ?? env.MERCHANT_NAME;
  const payout = payment.pajOrder;

  const fiat = new Intl.NumberFormat("en-NG", {
    style: "currency", currency: payment.fiatCurrency.toUpperCase(), maximumFractionDigits: 0,
  }).format(parseFloat(payment.fiatAmount));

  const paidAt = formatFull(payment.paidAt ?? payment.createdAt);
  const isDemo = payout?.status !== undefined && !process.env.PAJ_API_KEY;

  return (
    <AppShell>
      {isDemo && <div style={{ marginBottom: 12 }}><DemoBadge text="Demo: the shop's naira payout is simulated" /></div>}
      <div className={`${s.card} ${s.cardFlush}`}>
        <div className={s.success}>
          <div className={s.check} aria-hidden>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
              <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <p className={s.eyebrow}>Receipt · Paid ✓</p>
          <div className={s.successAmount}>{fiat}</div>
          <p className={s.muted}>{merchantName} received payment.</p>
        </div>

        <div className={s.section}>
          <div className={s.lines}>
            <div className={s.line}><span className={s.lineLabel}>Merchant</span><span className={s.lineValue}>{merchantName}</span></div>
            <div className={s.line}><span className={s.lineLabel}>Amount</span><span className={s.lineValue}>{fiat}</span></div>

            {payout && (
              <>
                <div className={s.line}>
                  <span className={s.lineLabel}>Paid with</span>
                  <span className={s.lineValue}>{payout.symbol}</span>
                </div>
                <div className={s.line}>
                  <span className={s.lineLabel}>Token sent</span>
                  <span className={s.lineValue}>
                    {(Number(payout.tokenAmount) / 10 ** payout.decimals).toFixed(Math.min(payout.decimals, 6))} {payout.symbol}
                  </span>
                </div>
                <div className={s.line}>
                  <span className={s.lineLabel}>Naira to merchant</span>
                  <span className={s.lineValue}>
                    {payout.status === "COMPLETED" ? "Sent" : payout.status === "ERROR" ? "Being resolved" : "On its way"}{" "}
                    · {payout.bankName} ••{payout.accountLast4}
                  </span>
                </div>
              </>
            )}

            {payment.rate && (
              <div className={s.line}>
                <span className={s.lineLabel}>Rate</span>
                <span className={s.lineValue}>1 USD ≈ ₦{payment.rate.fiatPerUsdc}</span>
              </div>
            )}
            <div className={s.line}><span className={s.lineLabel}>Date</span><span className={s.lineValue}>{paidAt}</span></div>
            <div className={s.line}>
              <span className={s.lineLabel}>Reference</span>
              <span className={`${s.lineValue} ${s.mono}`}>{formatReference(payment.id)}</span>
            </div>
          </div>

          <div className={s.help}>
            <span className={s.helpIcon} aria-hidden>?</span>
            <span>
              <b>Trouble with your payment?</b>{" "}
              Contact {merchantName} and quote reference {formatReference(payment.id)}.
            </span>
          </div>

          <div className={`${s.btnRow} ${s.noPrint}`}>
            <ReceiptActions />
          </div>
          <Attribution />
        </div>
      </div>
    </AppShell>
  );
}
