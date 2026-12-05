"use client";
import { useState } from "react";
import QRCode from "qrcode";
import s from "@/components/ui.module.css";
import { AppShell } from "@/components/AppShell";
import { errorCopy } from "@/lib/payments/errorCopy";

const FIAT_CURRENCIES = ["ngn", "usd", "eur", "gbp", "cad", "aud", "myr", "php"];
const CURRENCY_LABELS: Record<string, string> = {
  ngn: "NGN · Nigerian Naira", usd: "USD · US Dollar", eur: "EUR · Euro",
  gbp: "GBP · British Pound", cad: "CAD · Canadian Dollar", aud: "AUD · Australian Dollar",
  myr: "MYR · Malaysian Ringgit", php: "PHP · Philippine Peso",
};
const SYMBOLS: Record<string, string> = { ngn: "₦", usd: "$", eur: "€", gbp: "£", cad: "$", aud: "$", myr: "RM", php: "₱" };

type Result = { url: string; qr: string; amount: string; currency: string };

export default function MerchantForm() {
  const [amount, setAmount]         = useState("");
  const [currency, setCurrency]     = useState("ngn");
  const [adminToken, setAdminToken] = useState("");
  const [loading, setLoading]       = useState(false);
  const [result, setResult]         = useState<Result | null>(null);
  const [error, setError]           = useState<string | null>(null);
  const [copied, setCopied]         = useState(false);

  async function handleCreate(e?: React.FormEvent) {
    e?.preventDefault();
    const amt = amount.replace(/,/g, "").trim();
    if (!/^\d+(\.\d{1,2})?$/.test(amt) || Number(amt) <= 0) { setError("Enter an amount, like 15000."); return; }
    if (!adminToken.trim()) { setError("Enter your admin token."); return; }

    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${adminToken.trim()}`,
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({ fiatAmount: amt, fiatCurrency: currency }),
      });
      const data = await res.json().catch(() => ({})) as { url?: string; error?: { code: string } };
      if (!res.ok || !data.url) { setError(errorCopy(data.error?.code)); return; }
      const qr = await QRCode.toDataURL(data.url, { width: 480, margin: 1, color: { dark: "#0e1220", light: "#ffffff" } });
      setResult({ url: data.url, qr, amount: amt, currency });
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    if (!result) return;
    try { await navigator.clipboard.writeText(result.url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
  }

  const formatted = (a: string, c: string) =>
    `${SYMBOLS[c] ?? ""}${Number(a).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

  if (result) {
    return (
      <AppShell>
        <div className={`${s.card} ${s.stack}`} style={{ textAlign: "center" }}>
          <div>
            <p className={s.eyebrow}>Payment link ready</p>
            <div className={s.successAmount}>{formatted(result.amount, result.currency)}</div>
            <p className={s.muted}>Show this QR code or share the link with your customer.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated locally */}
          <img src={result.qr} alt="QR code for the payment link" width={240} height={240} className={s.qr} />
          <div className={s.copyRow}>
            <input className={`${s.input} ${s.mono}`} readOnly value={result.url} aria-label="Payment link"
              onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={copy}>{copied ? "Copied ✓" : "Copy"}</button>
          </div>
          <a href={result.url} target="_blank" rel="noopener noreferrer" className={`${s.btn} ${s.btnPrimary}`}>
            Open checkout →
          </a>
          <button type="button" className={s.btnText} onClick={() => { setResult(null); setAmount(""); }}>
            Create another link
          </button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div style={{ margin: "8px 0 20px" }}>
        <h1 className={s.h1}>Create a payment link</h1>
        <p className={s.muted} style={{ marginTop: 6 }}>
          Set the price in your currency. Your customer pays with any Solana token, and you get the exact USDC.
        </p>
      </div>
      <form className={`${s.card} ${s.stack}`} onSubmit={handleCreate} noValidate>
        <div>
          <label className={s.label} htmlFor="amount">Amount</label>
          <div className={s.amountField}>
            <span className={s.amountPrefix} aria-hidden>{SYMBOLS[currency] ?? ""}</span>
            <input id="amount" className={s.input} inputMode="decimal" autoComplete="off" placeholder="15,000"
              value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))} autoFocus />
          </div>
        </div>
        <div>
          <label className={s.label} htmlFor="currency">Currency</label>
          <div className={s.selectWrap}>
            <select id="currency" className={s.select} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {FIAT_CURRENCIES.map((c) => <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className={s.label} htmlFor="admin">Admin token</label>
          <input id="admin" type="password" className={`${s.input} ${s.mono}`} autoComplete="off"
            placeholder="MERCHANT_ADMIN_TOKEN" value={adminToken} onChange={(e) => setAdminToken(e.target.value)} />
          <p className={s.hint}>Only the shop owner has this. It stops strangers creating links.</p>
        </div>
        {error && <div className={`${s.notice} ${s.noticeError}`} role="alert" style={{ marginTop: 0 }}>{error}</div>}
        <button type="submit" className={`${s.btn} ${s.btnPrimary}`} disabled={loading}>
          {loading ? <><span className={`${s.spinner} ${s.spinnerSm} ${s.spinnerLight}`} /> Creating link…</> : "Create payment link"}
        </button>
      </form>
      <p className={s.small} style={{ textAlign: "center", marginTop: 14 }}>
        The naira-to-USDC rate is locked when the link is created.
      </p>
    </AppShell>
  );
}
