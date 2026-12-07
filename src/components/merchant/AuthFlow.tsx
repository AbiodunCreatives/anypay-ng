"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import m from "./merchant.module.css";
import { MerchantFrame } from "./MerchantFrame";
import { Icon } from "@/components/Icon";
import { errorCopy } from "@/lib/payments/errorCopy";
import { parseContact, validBusinessName } from "@/lib/merchants/contact";
import type { PublicMerchant } from "@/lib/merchants/types";

export function AuthFlow({ mode }: { mode: "signup" | "signin" }) {
  const signup = mode === "signup";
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
    if (signup && !validBusinessName(name)) return setError(errorCopy("INVALID_BUSINESS_NAME"));
    if (!parseContact(contact)) return setError(errorCopy("INVALID_CONTACT"));
    setBusy(true); setError(null);
    try {
      const r = await post<{ demoCode?: string }>(signup ? "/api/merchant/signup" : "/api/merchant/signin", signup ? { businessName: name, contact } : { contact });
      if (!r.ok) return setError(errorCopy(r.data.error?.code));
      setDemoCode(r.data.demoCode ?? null); setStep("code");
    } catch { setError("We couldn't reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  async function verify(e?: React.FormEvent, value = code) {
    e?.preventDefault();
    if (busy) return;
    if (value.trim().length < 6) return setError("Enter the 6-digit code.");
    setBusy(true); setError(null);
    try {
      const r = await post<{ merchant?: PublicMerchant }>("/api/merchant/verify", { contact, code: value, businessName: name });
      if (!r.ok || !r.data.merchant) return setError(errorCopy(r.data.error?.code));
      router.replace(r.data.merchant.bank ? "/merchant" : "/merchant/onboarding/bank");
    } catch { setError("We couldn't reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  return (
    <MerchantFrame back={step === "code" ? undefined : "/"} title="">
      {signup && <div className={m.stepper} aria-label="Step 1 of 3"><span className={`${m.stepperBar} ${m.stepperOn}`} /><span className={m.stepperBar} /><span className={m.stepperBar} /></div>}
      <div>
        {signup && <p className={m.small}>Step 1 of 3</p>}
        <h1 className={m.h1} style={{ marginTop: 6 }}>{step === "code" ? "Enter your code" : signup ? "Accept any crypto. Get naira in your bank." : "Welcome back"}</h1>
        <p className={m.sub} style={{ marginTop: 10 }}>
          {step === "details" ? (signup ? "Set up in about a minute. No password needed." : "We'll send a 6-digit code. No password needed.") : `We sent a 6-digit code to ${maskContact(contact)}.`}
        </p>
      </div>
      {step === "details" ? (
        <form className={m.card} style={{ display: "flex", flexDirection: "column", gap: 18 }} onSubmit={sendCode} noValidate>
          {signup && <div className={m.field}>
            <label className={m.label} htmlFor="biz">Business name</label>
            <input id="biz" className={m.input} placeholder="e.g. Adebayo Gadgets" value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" autoFocus />
          </div>}
          <div className={m.field}>
            <label className={m.label} htmlFor="contact">Email or phone number</label>
            <input id="contact" className={m.input} placeholder="0803 123 4567 or you@shop.com" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="username" inputMode="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!!error} aria-describedby={error ? "auth-err" : undefined} autoFocus={!signup} />
          </div>
          {error && <p id="auth-err" className={m.err} role="alert">{error}</p>}
          <button className={m.btnBlack} type="submit" disabled={busy}>{busy ? "Sending code…" : "Send me a code"}</button>
          <p className={m.small} style={{ textAlign: "center" }}>{signup ? <>Already have an account? <Link href="/merchant/signin" className={m.link}>Sign in</Link></> : <>New here? <Link href="/merchant/signup" className={m.link}>Create an account</Link></>}</p>
        </form>
      ) : (
        <form className={m.card} style={{ display: "flex", flexDirection: "column", gap: 18 }} onSubmit={verify} noValidate>
          <div className={m.field}>
            <label className={m.label} htmlFor="code">6-digit code</label>
            <input id="code" className={m.input} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
              style={{ letterSpacing: "0.5em", fontSize: 24, fontWeight: 700, textAlign: "center" }}
              value={code} onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setCode(v); if (v.length === 6) void verify(undefined, v); }} autoFocus />
          </div>
          {demoCode && <div className={m.note} style={{ background: "#fff4d6", color: "#7a4a00" }}><Icon name="info" size={18} style={{ flexShrink: 0 }} /><span><b>Demo:</b> use code <b>{demoCode}</b>. No real code is sent.</span></div>}
          {error && <p id="auth-err" className={m.err} role="alert">{error}</p>}
          <button className={m.btnBlack} type="submit" disabled={busy || code.length < 6}>{busy ? "Checking…" : "Continue"}</button>
          <button type="button" className={m.textBtn} onClick={() => { setStep("details"); setCode(""); setError(null); }}>Use a different email or number</button>
        </form>
      )}
    </MerchantFrame>
  );
}

/** "0803 ••• 4567" / "a•••@shop.com": the code step shows where it went without echoing the whole contact. */
export function maskContact(c: string): string {
  if (c.includes("@")) { const [u, d] = c.split("@"); return `${u.slice(0, 1)}•••@${d}`; }
  return c.length > 7 ? `${c.slice(0, 4)}•••${c.slice(-4)}` : c;
}
