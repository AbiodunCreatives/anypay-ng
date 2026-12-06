"use client";
import { useRef, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";

const FIAT_CURRENCIES = ["ngn", "usd", "eur", "gbp", "cad", "aud", "myr", "php"];
const CURRENCY_LABELS: Record<string, string> = {
  ngn: "NGN — Nigerian Naira", usd: "USD — US Dollar", eur: "EUR — Euro",
  gbp: "GBP — British Pound", cad: "CAD — Canadian Dollar", aud: "AUD — Australian Dollar",
  myr: "MYR — Malaysian Ringgit", php: "PHP — Philippine Peso",
};

export default function MerchantForm() {
  const amountRef  = useRef<HTMLDivElement>(null);
  const tokenRef   = useRef<HTMLDivElement>(null);
  const [currency, setCurrency] = useState("ngn");
  const [loading, setLoading]   = useState(false);
  const [result, setResult]     = useState<{ url: string; qr: string } | null>(null);
  const [error, setError]       = useState<string | null>(null);

  async function handleCreate() {
    const amount     = amountRef.current?.innerText.trim() ?? "";
    const adminToken = tokenRef.current?.innerText.trim() ?? "";

    if (!amount) { setError("Enter an amount"); return; }
    if (!adminToken) { setError("Enter your admin token"); return; }

    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "authorization": `Bearer ${adminToken}`,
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

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        <div>
          <div style={labelStyle}>Amount</div>
          <div
            ref={amountRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder="15000"
            style={editableStyle}
            onKeyDown={(e) => {
              // Allow: digits, dot, backspace, delete, arrows, tab
              const allowed = /^[0-9.]$/.test(e.key) ||
                ["Backspace","Delete","ArrowLeft","ArrowRight","Tab","Enter"].includes(e.key) ||
                (e.metaKey || e.ctrlKey);
              if (!allowed) e.preventDefault();
              if (e.key === "Enter") { e.preventDefault(); handleCreate(); }
            }}
          />
        </div>

        <div>
          <div style={labelStyle}>Currency</div>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} style={selectStyle}>
            {FIAT_CURRENCIES.map((c) => (
              <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>
            ))}
          </select>
        </div>

        <div>
          <div style={labelStyle}>Admin token</div>
          <div
            ref={tokenRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder="local-dev-admin-token-32chars!!"
            style={{ ...editableStyle, fontFamily: "monospace", fontSize: 13 }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); handleCreate(); }
            }}
          />
        </div>

        {error && <p style={{ color: "#dc2626", fontSize: 14, margin: 0 }}>{error}</p>}

        <button onClick={handleCreate} disabled={loading} style={btnStyle}>
          {loading ? "Creating…" : "Create payment link"}
        </button>
      </div>

      {result && (
        <div style={{ marginTop: 32, padding: 24, background: "#fff", borderRadius: 12, border: "1px solid #e5e7eb" }}>
          <p style={{ fontWeight: 600, marginBottom: 12 }}>Payment link created</p>
          <Image src={result.qr} alt="QR code" width={240} height={240} style={{ display: "block", margin: "0 auto 16px" }} />
          <div
            style={{ ...editableStyle, fontFamily: "monospace", fontSize: 12, color: "#374151" }}
            onClick={(e) => {
              const sel = window.getSelection();
              const range = document.createRange();
              range.selectNodeContents(e.currentTarget);
              sel?.removeAllRanges();
              sel?.addRange(range);
            }}
          >
            {result.url}
          </div>
          <a href={result.url} target="_blank" rel="noopener noreferrer"
            style={{ display: "block", textAlign: "center", marginTop: 12, color: "#2563eb" }}>
            Open link →
          </a>
        </div>
      )}
    </main>
  );
}

const labelStyle: React.CSSProperties = {
  fontSize: 13, fontWeight: 500, marginBottom: 4, color: "#374151",
};
const editableStyle: React.CSSProperties = {
  width: "100%", padding: "10px 12px", border: "1px solid #d1d5db", borderRadius: 8,
  fontSize: 15, boxSizing: "border-box", background: "#fff", minHeight: 42,
  outline: "none", cursor: "text",
};
const selectStyle: React.CSSProperties = {
  width: "100%", padding: "10px 12px", border: "1px solid #d1d5db", borderRadius: 8,
  fontSize: 15, boxSizing: "border-box", background: "#fff",
};
const btnStyle: React.CSSProperties = {
  padding: "12px 0", background: "#111827", color: "#fff", border: "none",
  borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", minHeight: 44,
};
