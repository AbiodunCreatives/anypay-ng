import type { Metadata } from "next";
import Link from "next/link";
import p from "../page.module.css";
import { SiteNav } from "@/components/SiteNav";

export const metadata: Metadata = { title: "How it works" };

const STEPS = [
  { n: "1", title: "Sign up and add your bank", body: "Create an account with your email or phone. Add your bank account and confirm the name before you save. No password needed." },
  { n: "2", title: "Create a naira price QR or link", body: "Type the amount on the keypad. You get a QR code and a link you can show at the counter or share on WhatsApp." },
  { n: "3", title: "The buyer pays, you get naira", body: "They scan with Phantom or Solflare and pay with any liquid Solana token, in one approval. No wallet connect. PAJ Cash sends the naira to your bank." },
];

export default function HowItWorksPage() {
  return (
    <div className={p.shell} style={{ height: "auto", minHeight: "100svh", overflow: "auto", background: "#eeeaf8" }}>
      <SiteNav />
      <main id="main" className={p.stepsPage}>
        <h1 className={p.h1}>How it works</h1>
        <p className={p.lead}>Three steps, from sign-up to naira in your bank.</p>
        <ol className={p.steps}>
          {STEPS.map((s) => (
            <li key={s.n} className={p.step}>
              <span className={p.num}>{s.n}</span>
              <div><h2>{s.title}</h2><p>{s.body}</p></div>
            </li>
          ))}
        </ol>
        <div className={p.cta} style={{ justifyContent: "flex-start", marginTop: 32 }}>
          <Link href="/merchant/signup" className={p.btnDark}>Get started</Link>
        </div>
      </main>
    </div>
  );
}
