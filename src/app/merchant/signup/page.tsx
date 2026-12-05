"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { Icon } from "@/components/Icon";
import { errorCopy } from "@/lib/payments/errorCopy";
import { parseContact, validBusinessName } from "@/lib/merchants/contact";
import type { PublicMerchant } from "@/lib/merchants/types";

export default function SignUpPage() {
  const router = useRouter();
  const [step, setStep] = useState<"details" | "code">("details");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post<T>(url: string, body: unknown): Promise<{ ok: boolean; data: T & { error?: { code: string } } }> {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: { code: string } } };
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    if (!validBusinessName(name)) return setError(errorCopy("INVALID_BUSINESS_NAME"));
    if (!parseContact(contact)) return setError(errorCopy("INVALID_CONTACT"));
    setBusy(true); setError(null);
    try {
      const r = await post<{ demoCode?: string }>("/api/merchant/signup", { businessName: name, contact });
      if (!r.ok) return setError(errorCopy(r.data.error?.code));
      setDemoCode(r.data.demoCode ?? null); setStep("code");
    } catch { setError("We couldn't reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (code.trim().length < 6) return setError("Enter the 6-digit code.");
    setBusy(true); setError(null);
    try {
      const r = await post<{ merchant?: PublicMerchant }>("/api/merchant/verify", { contact, code });
      if (!r.ok || !r.data.merchant) return setError(errorCopy(r.data.error?.code));
      router.replace(r.data.merchant.bank ? "/merchant" : "/merchant/onboarding/bank");
    } catch { setError("We couldn't reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  return (
    <MerchantFrame back={step === "code" ? undefined : "/"} title="">
      <div className={m.stepper} aria-label="Step 1 of 3"><span className={`${m.stepperBar} ${m.stepperOn}`} /><span className={m.stepperBar} /><span className={m.stepperBar} /></div>
      <div>
        <p className={m.small}>Step 1 of 3</p>
        <h1 className={m.h1} style={{ marginTop: 6 }}>{step === "details" ? "Accept any crypto. Get naira in your bank." : "Enter your code"}</h1>
        <p className={m.sub} style={{ marginTop: 10 }}>
          {step === "details" ? "Set up in about a minute. No password needed." : `We sent a 6-digit code to ${contact}.`}
        </p>
      </div>
      {step === "details" ? (
        <form className={m.card} style={{ display: "flex", flexDirection: "column", gap: 18 }} onSubmit={sendCode} noValidate>
          <div className={m.field}>
            <label className={m.label} htmlFor="biz">Business name</label>
            <input id="biz" className={m.input} placeholder="e.g. Adebayo Gadgets" value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" autoFocus />
          </div>
          <div className={m.field}>
            <label className={m.label} htmlFor="contact">Email or phone number</label>
            <input id="contact" className={m.input} placeholder="0803 123 4567 or you@shop.com" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="username" inputMode="email" />
          </div>
          {error && <p className={m.err} role="alert">{error}</p>}
          <button className={m.btnBlack} type="submit" disabled={busy}>{busy ? "Sending code…" : "Send me a code"}</button>
        </form>
      ) : (
        <form className={m.card} style={{ display: "flex", flexDirection: "column", gap: 18 }} onSubmit={verify} noValidate>
          <div className={m.field}>
            <label className={m.label} htmlFor="code">6-digit code</label>
            <input id="code" className={m.input} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
              style={{ letterSpacing: "0.5em", fontSize: 24, fontWeight: 700, textAlign: "center" }}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
          </div>
          {demoCode && <div className={m.note} style={{ background: "#fff4d6", color: "#7a4a00" }}><Icon name="info" size={18} style={{ flexShrink: 0 }} /><span><b>Demo mode.</b> No real code is sent. Use <b>{demoCode}</b>.</span></div>}
          {error && <p className={m.err} role="alert">{error}</p>}
          <button className={m.btnBlack} type="submit" disabled={busy || code.length < 6}>{busy ? "Checking…" : "Continue"}</button>
          <button type="button" className={m.textBtn} onClick={() => { setStep("details"); setCode(""); setError(null); }}>Use a different email or number</button>
        </form>
      )}
    </MerchantFrame>
  );
}
