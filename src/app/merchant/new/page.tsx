"use client";
import { useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";

const FIAT_CURRENCIES = ["ngn", "usd", "eur", "gbp", "cad", "aud", "myr", "php"];
const CURRENCY_LABELS: Record<string, string> = {
  ngn: "NGN — Nigerian Naira", usd: "USD — US Dollar", eur: "EUR — Euro",
  gbp: "GBP — British Pound", cad: "CAD — Canadian Dollar", aud: "AUD — Australian Dollar",
  myr: "MYR — Malaysian Ringgit", php: "PHP — Philippine Peso",
};

export default function MerchantNewPage() {
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("ngn");
  const [adminToken, setAdminToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ url: string; qr: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${adminToken}`,
          "idempotency-key": `${Date.now()}-${Math.random()}`,
        },
        body: JSON.stringify({ fiatAmount: amount, fiatCurrency: currency }),
      });
      const data = await res.json() as { url?: string; error?: { code: string } };
      if (!res.ok || !data.url) {
        setError(data.error?.code ?? "Failed to create payment link");
        return;
      }
      const qr = await QRCode.toDataURL(data.url, { width: 240, margin: 2 });
      setResult({ url: data.url, qr });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "48px auto", padding: "0 16px" }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 8 }}>Create payment link</h1>
      <p style={{ color: "#6b7280", marginBottom: 24, fontSize: 14 }}>
        Enter the amount in your currency. The shopper will pay with any Solana token.
      </p>
      <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <label style={labelStyle}>Amount</label>
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="15000"
            required
            style={inputStyle}
          />
        </div>
        <div>
          <label style={labelStyle}>Currency</label>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} style={inputStyle}>
            {FIAT_CURRENCIES.map((c) => (
              <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>
            ))}
          </select>
        </div>
        <div>
          <label style={labelStyle}>Admin token</label>
          <input
            type="password"
            value={adminToken}
            onChange={(e) => setAdminToken(e.target.value)}
            placeholder="Your MERCHANT_ADMIN_TOKEN"
            required
            style={inputStyle}
          />
        </div>
        {error && <p style={{ color: "#dc2626", fontSize: 14 }}>{error}</p>}
        <button type="submit" disabled={loading} style={btnStyle}>
          {loading ? "Creating…" : "Create payment link"}
        </button>
      </form>

      {result && (
        <div style={{ marginTop: 32, padding: 24, background: "#fff", borderRadius: 12, border: "1px solid #e5e7eb" }}>
          <p style={{ fontWeight: 600, marginBottom: 12 }}>Payment link created</p>
          <Image src={result.qr} alt="QR code for payment link" width={240} height={240} style={{ display: "block", margin: "0 auto 16px" }} />
          <input
            readOnly
            value={result.url}
            style={{ ...inputStyle, fontFamily: "monospace", fontSize: 12 }}
            onClick={(e) => (e.target as HTMLInputElement).select()}
          />
          <a href={result.url} target="_blank" rel="noopener noreferrer" style={{ display: "block", textAlign: "center", marginTop: 12, color: "#2563eb" }}>
            Open link →
          </a>
        </div>
      )}
    </main>
  );
}

const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 500, marginBottom: 4, color: "#374151" };
const inputStyle: React.CSSProperties = { width: "100%", padding: "10px 12px", border: "1px solid #d1d5db", borderRadius: 8, fontSize: 15, boxSizing: "border-box", background: "#fff" };
const btnStyle: React.CSSProperties = { padding: "12px 0", background: "#111827", color: "#fff", border: "none", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", minHeight: 44 };
