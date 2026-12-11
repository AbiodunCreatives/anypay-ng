"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { PaymentList } from "@/components/merchant/PaymentList";
import { Icon } from "@/components/Icon";
import { useSummary } from "@/components/merchant/useSummary";
import { formatNaira } from "@/lib/ui/format";
import { initialsOf } from "@/lib/merchants/contact";

/** Collapsible static QR card shown on the dashboard once a bank is linked. */
function StaticQrSection({ slug, businessName }: { slug: string; businessName: string }) {
  const [open, setOpen] = useState(false);
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const url = `${typeof window !== "undefined" ? window.location.origin : ""}/p/${slug}`;

  useEffect(() => {
    if (!open) return;
    QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: "H", color: { dark: "#0c0d10", light: "#ffffff" } })
      .then(setQrSrc).catch(() => setQrSrc(null));
  }, [open, url]);

  return (
    <div className={m.card} style={{ padding: 0, overflow: "hidden" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "16px 20px", background: "none", border: 0, cursor: "pointer", font: "inherit",
          fontWeight: 650, fontSize: 15,
        }}
        aria-expanded={open}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Icon name="qr" size={20} />
          My QR code
        </span>
        <Icon name="chevron" size={18} style={{ transform: open ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
      </button>

      {open && (
        <div style={{ padding: "0 20px 20px", display: "flex", flexDirection: "column", gap: 14, borderTop: "1px solid var(--border)" }}>
          <p className={m.small} style={{ paddingTop: 14 }}>
            Print or share this once. Buyers scan it with their <b>phone camera</b> (not a wallet scanner), type the
            amount, then pay from Phantom or Solflare on the next screen. No new link needed per sale.
          </p>

          {/* QR image */}
          <div style={{ display: "flex", justifyContent: "center", padding: "12px 0" }}>
            {qrSrc
              ? <img src={qrSrc} alt={`Phone-camera QR code to open ${businessName}'s pay page`} width={200} height={200} style={{ borderRadius: 12 }} />
              : <span className={m.spin} aria-label="Generating QR…" />
            }
          </div>
          <p className={m.small} style={{ textAlign: "center", marginTop: -6 }}>Scan with your phone camera</p>

          {/* Copy link */}
          <div style={{ display: "flex", gap: 8 }}>
            <input
              readOnly
              value={url}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              style={{
                flex: 1, padding: "10px 12px", background: "var(--surface2)", border: "1px solid var(--border)",
                borderRadius: 10, fontSize: 13, fontFamily: "monospace", color: "var(--text2)",
              }}
            />
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(url)}
              className={m.roundBtn}
              title="Copy link"
            >
              <Icon name="copy" size={18} />
            </button>
          </div>

          <Link href={`/p/${slug}`} target="_blank" rel="noopener noreferrer" className={m.btnWhite} style={{ height: 48, fontSize: 14 }}>
            Preview as buyer →
          </Link>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const { data, error } = useSummary();
  if (!data) {
    return <MerchantFrame nav="home"><div className={m.empty}>{error ? "We couldn't load your payments. Retrying…" : <span className={m.spin} style={{ display: "inline-block" }} aria-label="Loading" />}</div></MerchantFrame>;
  }
  const { merchant, payments } = data;
  const bank = merchant.bank;
  return (
    <MerchantFrame nav="home">
      <header className={m.welcome}>
        <span className={m.avatar} aria-hidden>{initialsOf(merchant.businessName)}</span>
        <div><div className={m.welcomeSmall}>Welcome back</div><div className={m.welcomeName}>{merchant.businessName}</div></div>
      </header>

      <section className={m.gradCard} aria-label="Received today">
        <div className={m.gradTop}>
          <span className={m.gradLabel}>Received today</span>
          <span className={m.gradPill}>{data.countToday} payment{data.countToday === 1 ? "" : "s"}</span>
        </div>
        <div>
          <div className={m.bigNum}><small>₦</small>{formatNaira(data.receivedToday).slice(1)}</div>
          {(data.inTransit > 0 || data.needsAttention > 0) && (
            <p className={m.gradSub} style={{ fontWeight: 650 }}>
              {data.inTransit > 0 && <>On its way to your bank: {formatNaira(data.inTransit)}. </>}
              {data.needsAttention > 0 && <>{data.needsAttention} payout{data.needsAttention === 1 ? "" : "s"} need attention.</>}
            </p>
          )}
          <p className={m.gradSub}>{bank ? <>Payouts to {bank.name} ••{bank.last4}</> : "Add a bank account to get paid"}</p>
        </div>
      </section>

      {bank ? (
        <Link href="/merchant/new" className={m.btnBlack}><Icon name="plus" size={22} strokeWidth={2.4} />New payment</Link>
      ) : (
        <Link href="/merchant/onboarding/bank" className={m.btnLime}><Icon name="bank" size={22} />Add your bank to start</Link>
      )}

      {/* Static merchant QR — shown once bank is set up */}
      {bank && merchant.slug && (
        <StaticQrSection slug={merchant.slug} businessName={merchant.businessName} />
      )}

      <div className={m.sectionHead}>
        <h2 className={m.h2}>Recent payments</h2>
        <Link href="/merchant/payments" className={m.link}>See all</Link>
      </div>
      <PaymentList payments={payments} limit={5} />
    </MerchantFrame>
  );
}
