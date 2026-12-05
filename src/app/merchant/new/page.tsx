"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { Keypad } from "@/components/merchant/Keypad";
import { createPaymentRequest } from "@/lib/ui/createPayment";
import { errorCopy } from "@/lib/payments/errorCopy";
import { applyKey, formatTyped, overLimit, toAmount, type Key } from "@/lib/ui/keypad";

export default function NewPaymentPage() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsBank, setNeedsBank] = useState(false);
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

  const keyRef = useRef<{ sig: string; key: string } | null>(null);

  async function create() {
    if (!amount || busy) return;
    setBusy(true); setError(null);
    // Same amount + note keeps the same idempotency key, so a retry can never create two payments.
    const sig = `${amount}|${note.trim()}`;
    if (keyRef.current?.sig !== sig) keyRef.current = { sig, key: crypto.randomUUID() };
    const r = await createPaymentRequest({ amount, note: note.trim(), idempotencyKey: keyRef.current.key });
    if (r.ok) { router.push(`/merchant/payments/${r.id}`); return; } // stay busy until the page changes
    setBusy(false);
    if (r.unauthorized) { router.replace("/merchant/signin"); return; }
    setError(r.code === "NETWORK" ? "We couldn't reach the server. Check your connection and try again." : errorCopy(r.code));
    setNeedsBank(r.code === "BANK_REQUIRED");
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
      {error && <p className={m.err} role="alert">{error}{needsBank && <> <Link href="/merchant/onboarding/bank" className={m.link}>Add your bank</Link></>}</p>}
      <button type="button" className={m.btnBlack} disabled={!amount || busy} onClick={create}>{busy ? "Creating…" : "Create payment"}</button>
      {!amount && <p className={m.small} style={{ textAlign: "center" }} aria-live="polite">{overLimit(value) ? "That is over the ₦300,000 limit." : "Enter an amount to continue."}</p>}
    </MerchantFrame>
  );
}
