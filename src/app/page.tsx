import Link from "next/link";

export default function HomePage() {
  return (
    <main style={{ maxWidth: 480, margin: "80px auto", padding: "0 16px", textAlign: "center" }}>
      <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 12 }}>AnyPay</h1>
      <p style={{ color: "#6b7280", marginBottom: 32, fontSize: 16 }}>
        Pay with any Solana token. Merchants price in naira. Shoppers pay with what they hold.
      </p>
      <Link href="/merchant/new" style={{ display: "inline-block", padding: "12px 28px", background: "#111827", color: "#fff", borderRadius: 8, fontWeight: 600, textDecoration: "none", fontSize: 15 }}>
        Create a payment link →
      </Link>
    </main>
  );
}
