"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { Keypad } from "@/components/merchant/Keypad";
import { errorCopy } from "@/lib/payments/errorCopy";
import { applyKey, formatTyped, overLimit, toAmount, type Key } from "@/lib/ui/keypad";

export default function NewPaymentPage() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = toAmount(value);

  // Physical keyboard works too (outside the note field).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key === "Backspace" ? "back" : /^[0-9.]$/.test(e.key) ? e.key : null;
      if (k) setValue((v) => applyKey(v, k as Key));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  async function create() {
    if (!amount) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ fiatAmount: amount, fiatCurrency: "ngn", note: note.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as { payment?: { id: string }; error?: { code: string } };
      if (res.status === 401) { router.replace("/merchant/signup"); return; }
      if (!res.ok || !data.payment) { setError(errorCopy(data.error?.code)); return; }
      router.push(`/merchant/payments/${data.payment.id}`);
    } catch { setError("We couldn't reach the server. Check your connection and try again."); setBusy(false); }
  }

  return (
    <MerchantFrame back="/merchant" title="New payment">
      <div className={m.amountDisplay} aria-live="polite">
        <div className={`${m.amountBig} ${value ? "" : m.amountZero}`}><small>₦</small>{formatTyped(value)}</div>
        <p className={m.small} style={{ marginTop: 4 }}>{overLimit(value) ? "The limit is ₦300,000 per payment." : "Price in naira. The buyer pays in any token."}</p>
      </div>
      <div className={m.field}>
        <label className={m.label} htmlFor="note">Note (optional)</label>
        <input id="note" className={m.input} placeholder="e.g. iPhone 12" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Keypad value={value} onChange={setValue} />
      {error && <p className={m.err} role="alert">{error}</p>}
      <button type="button" className={m.btnBlack} disabled={!amount || busy} onClick={create}>{busy ? "Creating…" : "Create payment"}</button>
    </MerchantFrame>
  );
}
