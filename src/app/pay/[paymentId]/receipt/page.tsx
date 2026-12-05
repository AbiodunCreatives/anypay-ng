import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { env } from "@/config/env";
import { refreshPayout } from "@/lib/payouts/service";
import type { Merchant } from "@/lib/merchants/types";
import { Attribution } from "@/components/Attribution";
import { AppShell } from "@/components/AppShell";
import { formatUsdc, formatTokenAmount, sanitizeTokenString } from "@/lib/money/format";
import s from "@/components/ui.module.css";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { formatFull, formatReference, isOnChainSignature } from "@/lib/ui/format";
import { ReceiptActions } from "./ReceiptActions";

export default async function ReceiptPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const store = await getStore();
  const stored = await store.getPayment(paymentId);
  // A receipt exists only for a payment verified on-chain.
  if (!stored || stored.status !== "confirmed") notFound();
  const payment = await refreshPayout(stored);
  const merchant = payment.merchantId ? await store.getKV<Merchant>(`merchant:${payment.merchantId}`) : null;
  const merchantName = merchant?.businessName ?? payment.demoMerchantName ?? stored.demoMerchantName ?? env.MERCHANT_NAME;
  const payout = payment.payout;

  const attempt = payment.paidAttemptId ? await store.getAttempt(payment.paidAttemptId) : null;
  const fmt = (amount: string, frac = 0) => new Intl.NumberFormat("en-NG", {
    style: "currency", currency: payment.fiatCurrency.toUpperCase(), maximumFractionDigits: frac,
  }).format(parseFloat(amount));

  const fiat = fmt(payment.fiatAmount);
  const rate = fmt(payment.rate.fiatPerUsdc, 2);
  const usdc = formatUsdc(BigInt(payment.usdcTargetAtomic));
  const cluster = env.SOLANA_CLUSTER;
  const solscanUrl = isOnChainSignature(payment.paidSignature)
    ? `https://solscan.io/tx/${payment.paidSignature}${cluster !== "mainnet" ? "?cluster=devnet" : ""}`
    : null;
  const paidAt = formatFull(payment.paidAt ?? attempt?.updatedAt ?? payment.createdAt);
  const sym = attempt ? sanitizeTokenString(attempt.inputSymbol ?? "", 10) : "";
  const paidWith = attempt
    ? attempt.path === "direct-usdc"
      ? `${formatUsdc(BigInt(attempt.inAmountAtomic))} USDC`
      : `${formatTokenAmount(BigInt(attempt.inAmountAtomic), attempt.inputDecimals, 6)} ${sym || (attempt.inputMint === "So11111111111111111111111111111111111111112" ? "SOL" : "tokens")}`
    : null;

  return (
    <AppShell cluster={cluster}>
      {payout?.mode === "mock" && <div style={{ marginBottom: 12 }}><DemoBadge text="Demo: the shop's naira payout is simulated" /></div>}
      <div className={`${s.card} ${s.cardFlush}`}>
        <div className={s.success}>
          <div className={s.check} aria-hidden>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <p className={s.eyebrow}>Receipt · Paid ✓</p>
          <div className={s.successAmount}>{fiat}</div>
          <p className={s.muted}>{merchantName} received {usdc} USDC.</p>
        </div>
        <div className={s.section}>
          <div className={s.lines}>
            <div className={s.line}><span className={s.lineLabel}>Merchant</span><span className={s.lineValue}>{merchantName}</span></div>
            <div className={s.line}><span className={s.lineLabel}>Price</span><span className={s.lineValue}>{fiat}</span></div>
            <div className={s.line}><span className={s.lineLabel}>Merchant received</span><span className={s.lineValue}>{usdc} USDC</span></div>
            {paidWith && <div className={s.line}><span className={s.lineLabel}>Paid with</span><span className={s.lineValue}>{paidWith}</span></div>}
            <div className={s.line}><span className={s.lineLabel}>Rate</span><span className={s.lineValue}>1 USDC = {rate}</span></div>
            {payout && (
              <div className={s.line}>
                <span className={s.lineLabel}>Naira to merchant&apos;s bank</span>
                <span className={s.lineValue}>
                  {payout.status === "COMPLETED" ? "Sent" : payout.status === "ERROR" ? "Being sorted out. You don't need to do anything." : "On its way"} · {payout.bankName}{payout.accountLast4 ? ` ••${payout.accountLast4}` : ""}
                  {payout.mode === "mock" && <span className={s.small} style={{ display: "block", fontWeight: 500 }}>Demo: simulated, no real naira moved</span>}
                </span>
              </div>
            )}
            <div className={s.line}><span className={s.lineLabel}>Date</span><span className={s.lineValue}>{paidAt}</span></div>
            <div className={s.line}><span className={s.lineLabel}>Reference</span><span className={`${s.lineValue} ${s.mono}`}>{formatReference(payment.id)}</span></div>
            {isOnChainSignature(payment.paidSignature) && payment.paidSignature && (
              <div className={s.line}>
                <span className={s.lineLabel}>Transaction</span>
                <span className={`${s.lineValue} ${s.mono}`}>{payment.paidSignature.slice(0, 6)}…{payment.paidSignature.slice(-6)}</span>
              </div>
            )}
          </div>
          <div className={s.help}>
            <span className={s.helpIcon} aria-hidden>?</span>
            <span><b>Trouble with your payment?</b>Contact {merchantName} and quote reference {formatReference(payment.id)}.</span>
          </div>
          <div className={`${s.btnRow} ${s.noPrint}`}>
            {solscanUrl && <a href={solscanUrl} target="_blank" rel="noopener noreferrer" className={`${s.btn} ${s.btnGhost}`}>View on Solscan ↗</a>}
            <ReceiptActions />
          </div>
          <Attribution />
        </div>
      </div>
    </AppShell>
  );
}
