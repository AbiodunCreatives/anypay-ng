import Link from "next/link";
import p from "./page.module.css";
import { SiteNav } from "@/components/SiteNav";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { isDemoPayouts } from "@/lib/payouts";

export default function HomePage() {
  const demo = isDemoPayouts();
  return (
    <div className={p.shell}>
      <SiteNav />
      <main id="main" className={p.hero}>
        {demo && <div className={p.demo}><DemoBadge text="Demo: naira payouts are simulated until PAJ Cash is connected" /></div>}
        <h1 className={p.h1}>Price in naira.<br />Get paid in any token.</h1>
        <p className={p.lead}>Show a QR code. Your customer pays with whatever Solana token they hold, in one approval. Naira lands in your bank account.</p>
        <div className={p.cta}>
          <Link href="/merchant/signup" className={p.btnDark}>Get started</Link>
          <Link href="/how-it-works" className={p.btnLight}>How it works</Link>
        </div>
      </main>
    </div>
  );
}
