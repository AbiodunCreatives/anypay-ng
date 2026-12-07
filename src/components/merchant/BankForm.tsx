"use client";
import { useEffect, useRef, useState } from "react";
import m from "./merchant.module.css";
import { Icon } from "../Icon";
import { BankPicker, BankLogo } from "./BankPicker";
import { errorCopy } from "@/lib/payments/errorCopy";
import { accountFieldState, cleanAccountNumber, ACCOUNT_LENGTH } from "@/lib/payouts/accountInput";
import type { Bank } from "@/lib/payouts/types";
import type { PublicMerchant } from "@/lib/merchants/types";

type Result = { key: string; status: "verified" | "not_found" | "unavailable"; accountName?: string };

/** Pick bank, type 10 digits, we check the account name, merchant confirms. The server re-checks on save. */
export function BankForm({ onSaved, submitLabel = "Yes, this is my account" }: {
  onSaved: (m: PublicMerchant) => void; submitLabel?: string;
}) {
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bank, setBank] = useState<Bank | null>(null);
  const [num, setNum] = useState("");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => { fetch("/api/merchant/banks").then((r) => r.json()).then((d: { banks: Bank[] }) => setBanks(d.banks ?? [])).catch(() => setError("We couldn't load the bank list. Refresh to try again.")); }, []);

  const digits = cleanAccountNumber(num);
  const key = bank ? `${bank.code}:${digits}` : "";
  const field = accountFieldState(num, !!bank, result && result.key === key
    ? { digits, status: result.status, accountName: result.accountName } : undefined);

  useEffect(() => {
    if (!bank || digits.length !== ACCOUNT_LENGTH) return;
    const mine = ++seq.current;
    fetch("/api/merchant/resolve", { signal: AbortSignal.timeout(10_000), method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bankCode: bank.code, accountNumber: digits }) })
      .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) as { accountName?: string } }))
      .then((r) => {
        if (mine !== seq.current) return; // a newer number was typed
        if (r.ok && r.body.accountName) setResult({ key, status: "verified", accountName: r.body.accountName });
        else setResult({ key, status: r.status === 404 ? "not_found" : "unavailable" });
      })
      .catch(() => { if (mine === seq.current) setResult({ key, status: "unavailable" }); });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- key already encodes bank + digits

  async function save() {
    if (!bank || field.kind !== "verified") return;
    setSaving(true); setError(null);
    try {
      const res = await fetch("/api/merchant/bank", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bankCode: bank.code, accountNumber: digits }) });
      const data = (await res.json().catch(() => ({}))) as { merchant?: PublicMerchant; error?: { code: string } };
      if (!res.ok || !data.merchant) { setError(errorCopy(data.error?.code ?? "ACCOUNT_UNAVAILABLE")); return; }
      onSaved(data.merchant);
    } catch { setError("We couldn't reach the server. Check your connection and try again."); }
    finally { setSaving(false); }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className={m.field}>
        <span className={m.label} id="bank-label">Bank</span>
        <button type="button" className={`${m.input} ${m.selectBtn}`} onClick={() => setOpen(true)} aria-labelledby="bank-label bank-value" aria-haspopup="dialog">
          <span id="bank-value" style={{ display: "flex", alignItems: "center", gap: 10 }}>{bank ? <><BankLogo name={bank.name} />{bank.name}</> : <span className={m.placeholder}>Select your bank</span>}</span>
          <Icon name="down" size={20} />
        </button>
      </div>

      <div className={m.field}>
        <label className={m.label} htmlFor="acct">Account number</label>
        <input id="acct" className={m.input} inputMode="numeric" autoComplete="off" placeholder="10-digit account number" maxLength={ACCOUNT_LENGTH + 4}
          value={digits} onChange={(e) => setNum(e.target.value)} aria-invalid={field.kind === "not_found"} aria-describedby="acct-state" />
        <div id="acct-state" aria-live="polite">
          {field.kind === "typing" && <p className={m.hint}>{field.remaining} more digit{field.remaining === 1 ? "" : "s"}</p>}
          {field.kind === "ready" && !bank && <p className={m.hint}>Choose your bank and we&apos;ll check this number.</p>}
          {field.kind === "resolving" && <div className={m.verify}><span className={m.spin} />Checking with your bank…</div>}
          {field.kind === "verified" && (
            <div className={`${m.verify} ${m.verifyOk}`}>
              <span className={m.tickBadge}><Icon name="check" size={16} strokeWidth={3} /></span>
              <span><span className={m.small} style={{ display: "block", fontWeight: 500 }}>Account name</span><span className={m.acct}>{field.accountName}</span></span>
            </div>
          )}
          {field.kind === "not_found" && <div className={`${m.verify} ${m.verifyBad}`}>{errorCopy("ACCOUNT_NOT_FOUND")}</div>}
          {field.kind === "unavailable" && <div className={`${m.verify} ${m.verifyBad}`}>{errorCopy("ACCOUNT_UNAVAILABLE")}</div>}
        </div>
      </div>

      <div className={m.note}><Icon name="info" size={18} style={{ flexShrink: 0, marginTop: 1 }} /><span>Payouts are sent by PAJ Cash. You never hold crypto. Naira only goes to the verified account name above.</span></div>
      {error && <p className={m.err} role="alert">{error}</p>}
      <button type="button" className={m.btnBlack} disabled={field.kind !== "verified" || saving} onClick={save}>
        {saving ? <span className={m.spin} style={{ borderTopColor: "#fff", borderColor: "rgba(255,255,255,.3)" }} /> : <Icon name="check" size={20} strokeWidth={2.6} />}
        {saving ? "Saving…" : submitLabel}
      </button>
      {open && <BankPicker banks={banks} selected={bank?.code} onClose={() => setOpen(false)} onSelect={(b) => { setBank(b); setOpen(false); }} />}
    </div>
  );
}
