"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Icon } from "@/components/Icon";
import { applyKey, formatTyped, overLimit, toAmount, type Key } from "@/lib/ui/keypad";
import { initialsOf } from "@/lib/merchants/contact";
import s from "@/components/ui.module.css";
import p from "./pay.module.css";

type Props = {
  merchantId: string;
  merchantName: string;
  slug: string;
  cluster: string;
};

const KEYS: Key[][] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [".", "0", "back"],
];

export function MerchantPayPage({ merchantId, merchantName, cluster }: Props) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempKey = useRef(crypto.randomUUID());
  const amount = toAmount(value);

  async function handlePay() {
    if (!amount || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // buyer-initiated: no auth token — the merchantId in the body authorises it
          "idempotency-key": idempKey.current,
        },
        body: JSON.stringify({
          fiatAmount: amount,
          fiatCurrency: "ngn",
          merchantId,
        }),
      });
      const data = await res.json() as { payment?: { id: string }; error?: { code: string } };
      if (!res.ok || !data.payment?.id) {
        setError(data.error?.code ?? "Could not create payment. Try again.");
        setBusy(false);
        // Rotate key so a retry creates a fresh payment
        idempKey.current = crypto.randomUUID();
        return;
      }
      router.push(`/pay/${data.payment.id}`);
    } catch {
      setError("Network error. Check your connection and try again.");
      setBusy(false);
      idempKey.current = crypto.randomUUID();
    }
  }

  return (
    <AppShell cluster={cluster}>
      {/* Merchant identity */}
      <div className={p.identity}>
        <span className={p.avatar} aria-hidden>{initialsOf(merchantName)}</span>
        <div className={p.identityText}>
          <span className={p.identityLabel}>Pay</span>
          <span className={p.identityName}>{merchantName}</span>
        </div>
      </div>

      {/* Amount display */}
      <div className={p.amountDisplay} aria-live="polite" aria-label={`Amount: ${value || "0"} naira`}>
        <div className={`${p.amountBig} ${!value ? p.amountZero : ""}`}>
          <small>₦</small>{formatTyped(value)}
        </div>
        {overLimit(value) ? (
          <p className={p.hint} style={{ color: "var(--red)" }}>Maximum is ₦300,000</p>
        ) : (
          <p className={p.hint}>Enter amount in naira</p>
        )}
      </div>

      {/* Keypad */}
      <div className={p.keypad} role="group" aria-label="Number pad">
        {KEYS.map((row, ri) => (
          <div key={ri} className={p.keyRow}>
            {row.map((key) => (
              <button
                key={key}
                type="button"
                aria-label={key === "back" ? "Delete" : key === "." ? "Decimal point" : key}
                className={`${p.key} ${key === "back" ? p.keyBack : ""}`}
                onClick={() => setValue((v) => applyKey(v, key))}
              >
                {key === "back"
                  ? <Icon name="backspace" size={22} strokeWidth={1.8} />
                  : key}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Error */}
      {error && (
        <div className={`${s.notice} ${s.noticeError}`} role="alert">
          <Icon name="info" size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* CTA */}
      <button
        type="button"
        className={p.payBtn}
        disabled={!amount || overLimit(value) || busy}
        onClick={handlePay}
      >
        {busy ? "Opening checkout…" : amount ? `Continue — ₦${formatTyped(value)}` : "Enter an amount"}
      </button>

      <p className={p.poweredBy}>
        Powered by{" "}
        <a href="https://rempa.app" target="_blank" rel="noopener noreferrer">Rempa</a>
        {" "}· Pay any Solana token, receive naira
      </p>
    </AppShell>
  );
}
