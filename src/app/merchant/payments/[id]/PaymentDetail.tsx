"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { QrCard } from "@/components/merchant/QrCard";
import { Timeline } from "@/components/merchant/Timeline";
import { StatusPill } from "@/components/merchant/StatusPill";
import { Confetti } from "@/components/merchant/Confetti";
import { Icon } from "@/components/Icon";
import { merchantStatus, merchantTimeline } from "@/lib/payouts/status";
import { usePoll } from "@/lib/ui/usePoll";
import { formatNaira, formatFull, formatReference } from "@/lib/ui/format";
import type { PublicPayment, PublicOrder } from "@/lib/payments/types";
import type { PaymentStatus } from "@/lib/payments/stateMachine";

export function PaymentDetail({ payment, url, businessName, bank, demo }: {
  payment: PublicPayment; url: string; businessName: string; bank: { name: string; last4: string } | null; demo: boolean;
}) {
  const [status, setStatus] = useState<PaymentStatus>(payment.status);
  const [order, setOrder] = useState<PublicOrder | undefined>(payment.order);
  const [paidAt, setPaidAt] = useState(payment.paidAt);
  const router = useRouter();
  const [simBusy, setSimBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function simulate() {
    if (simBusy) return;
    setSimBusy(true);
    try {
      const r = await fetch(`/api/payments/${payment.id}/simulate`, { method: "POST" });
      const d = await r.json().catch(() => ({})) as { id?: string };
      if (r.ok && d.id) router.replace(`/merchant/payments/${d.id}`);
    } finally { setSimBusy(false); }
  }

  const payoutStatus = order?.status;
  const view = merchantStatus({ status, payout: order ? { status: order.status } : undefined });
  const done = view === "naira_sent" || view === "failed" || view === "expired";

  // Poll status until terminal
  const tick = useCallback(async (): Promise<boolean> => {
    try {
      const sr = await fetch(`/api/payments/${payment.id}/status`, { cache: "no-store" });
      if (!sr.ok) return false;
      const st = (await sr.json()) as { status?: PaymentStatus; order?: PublicOrder };
      if (!st.status) return false;
      setStatus(st.status);
      if (st.order) setOrder(st.order);
      if (st.status === "confirmed") {
        setPaidAt((v) => v ?? Date.now());
        // Refresh payout status from PAJ
        const p = await fetch(`/api/payments/${payment.id}/payout`, { cache: "no-store" });
        const pd = await p.json() as { payout?: { status: string } | null };
        if (pd.payout && order) setOrder((o) => o ? { ...o, status: pd.payout!.status as typeof o.status } : o);
      }
      return true;
    } catch { return false; }
  }, [payment.id, order]);
  usePoll(tick, { baseMs: 3000, enabled: !done });

  const fiat = formatNaira(payment.fiatAmount);
  const paid = view === "paid" || view === "naira_sent" || (view === "failed" && status === "confirmed");
  const wa = `https://wa.me/?text=${encodeURIComponent(`Pay ${businessName} ${fiat}${payment.note ? ` for ${payment.note}` : ""}: ${url}`)}`;

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
  }

  return (
    <MerchantFrame back="/merchant" title={paid ? "Payment" : "Payment ready"} demo={demo}>
      {paid ? (
        <div className={m.success}>
          <Confetti />
          <div className={m.badge3d}><Icon name="check" size={46} strokeWidth={3} /></div>
          <h2 className={m.successTitle}>Payment confirmed</h2>
          <p className={m.goodsBanner} role="status">You can hand over the goods now.</p>
          <div className={m.bigNum} style={{ marginTop: 10 }}><small>₦</small>{fiat.slice(1)}</div>
          {payment.note && <span className={m.noteChip}>{payment.note}</span>}
        </div>
      ) : (
        <div className={m.readyAmount}>
          <p className={m.small}>{view === "expired" ? "This link expired" : "Customer pays"}</p>
          <div className={m.amountBig}><small>₦</small>{fiat.slice(1)}</div>
          {payment.note && <span className={m.noteChip}>{payment.note}</span>}
        </div>
      )}

      {!paid && view !== "expired" && (
        <>
          <QrCard url={url} brand={businessName} label="Scan with Phantom or Solflare. No wallet connect." />
          <div className={m.btnRow2}>
            <a className={m.btnBlack} href={wa} target="_blank" rel="noopener noreferrer"><Icon name="whatsapp" size={20} />WhatsApp</a>
            <button type="button" className={m.btnWhite} onClick={copy}><Icon name={copied ? "check" : "copy"} size={20} />{copied ? "Copied" : "Copy link"}</button>
          </div>
          {demo && <button type="button" className={m.btnWhite} style={{ marginTop: 8 }} onClick={simulate} disabled={simBusy}>{simBusy ? "Simulating…" : "Simulate payment (Demo)"}</button>}
        </>
      )}

      <section className={m.card} aria-label="Progress">
        <div className={m.sectionHead} style={{ marginBottom: 16 }}><h2 className={m.h2}>Progress</h2><StatusPill status={view} /></div>
        {view === "failed" && status === "confirmed" && (
          <div className={m.verifyBad} style={{ padding: 14, borderRadius: 16, marginBottom: 16, fontSize: 14 }} role="alert">
            Your customer&apos;s payment is confirmed. Your naira payout needs attention. Quote reference <b className={m.mono}>{formatReference(payment.id)}</b> to support.
          </div>
        )}
        <Timeline steps={merchantTimeline(view)} subs={{
          2: bank ? `${bank.name} ••${bank.last4}${demo && !order ? " · Demo: simulated" : ""}` : undefined,
        }} />
      </section>

      {paid && (
        <section className={m.card} aria-label="Receipt">
          <div className={m.lines}>
            <div className={m.line}><span className={m.lineK}>Price</span><span className={m.lineV}>{fiat}</span></div>
            {order && <div className={m.line}><span className={m.lineK}>Paid with</span><span className={m.lineV}>{order.symbol}</span></div>}
            {order && <div className={m.line}><span className={m.lineK}>Tokens sent</span><span className={m.lineV}>{(Number(order.tokenAmount) / 10 ** order.decimals).toFixed(Math.min(order.decimals, 6))} {order.symbol}</span></div>}
            {payment.rate && <div className={m.line}><span className={m.lineK}>Rate</span><span className={m.lineV}>1 USD ≈ {formatNaira(payment.rate.fiatPerUsdc, 2)}</span></div>}
            {paidAt && <div className={m.line}><span className={m.lineK}>Paid</span><span className={m.lineV}>{formatFull(paidAt)}</span></div>}
            <div className={m.line}><span className={m.lineK}>Reference</span><span className={`${m.lineV} ${m.mono}`}>{formatReference(payment.id)}</span></div>
          </div>
        </section>
      )}

      {paid && (
        <div className={`${m.noPrint}`} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <button type="button" className={m.btnBlack} onClick={() => window.print()}><Icon name="download" size={20} />Download or print receipt</button>
          <div className={m.btnRow2}>
            <Link href={`/pay/${payment.id}/receipt`} className={`${m.btnWhite} ${m.btnSm}`}>Open buyer receipt</Link>
            <Link href="/merchant/new" className={`${m.btnWhite} ${m.btnSm}`}>New payment</Link>
          </div>
        </div>
      )}
      {view === "expired" && <Link href="/merchant/new" className={m.btnBlack}>Create a new payment</Link>}
    </MerchantFrame>
  );
}
