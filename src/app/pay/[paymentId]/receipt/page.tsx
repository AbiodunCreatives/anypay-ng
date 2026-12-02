import { notFound } from "next/navigation";
import { getStore } from "@/lib/payments/store";
import { env } from "@/config/env";
import { Attribution } from "@/components/Attribution";
import { NetworkBanner } from "@/components/NetworkBanner";

export default async function ReceiptPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment || payment.status !== "confirmed") notFound();

  const fiatFormatted = new Intl.NumberFormat("en-NG", {
    style: "currency", currency: payment.fiatCurrency.toUpperCase(), maximumFractionDigits: 0,
  }).format(parseFloat(payment.fiatAmount));

  const usdcAmount = (Number(BigInt(payment.usdcTargetAtomic)) / 1_000_000).toFixed(2);
  const solscanUrl = `https://solscan.io/tx/${payment.paidSignature}${env.SOLANA_CLUSTER !== "mainnet" ? "?cluster=devnet" : ""}`;

  return (
    <>
      <NetworkBanner cluster={env.SOLANA_CLUSTER} />
      <main style={{ maxWidth: 420, margin: "32px auto", padding: "0 16px" }}>
        <div style={{ background: "#fff", borderRadius: 16, border: "1px solid #e5e7eb", padding: 24, boxShadow: "0 1px 3px rgba(0,0,0,0.08)" }}>
          <div style={{ fontSize: 48, textAlign: "center", marginBottom: 16 }}>✅</div>
          <h1 style={{ textAlign: "center", fontSize: 22, fontWeight: 700, margin: "0 0 4px" }}>Payment confirmed</h1>
          <p style={{ textAlign: "center", color: "#6b7280", fontSize: 14, margin: "0 0 24px" }}>
            {env.MERCHANT_NAME} received {usdcAmount} USDC
          </p>

          <div style={{ borderTop: "1px solid #f3f4f6", paddingTop: 16 }}>
            <ReceiptRow label="Amount" value={fiatFormatted} />
            <ReceiptRow label="USDC received" value={`${usdcAmount} USDC`} />
            <ReceiptRow label="Merchant" value={env.MERCHANT_NAME} />
            {payment.paidSlot && <ReceiptRow label="Slot" value={payment.paidSlot} />}
            {payment.paidSignature && (
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10, fontSize: 13 }}>
                <span style={{ color: "#6b7280" }}>Signature</span>
                <a href={solscanUrl} target="_blank" rel="noopener noreferrer" style={{ color: "#2563eb", maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {payment.paidSignature.slice(0, 20)}… →
                </a>
              </div>
            )}
          </div>

          <Attribution />
        </div>
      </main>
    </>
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10, fontSize: 13 }}>
      <span style={{ color: "#6b7280" }}>{label}</span>
      <span style={{ fontWeight: 500 }}>{value}</span>
    </div>
  );
}
