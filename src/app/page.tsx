import Link from "next/link";
import p from "./page.module.css";
import { Icon, type IconName } from "@/components/Icon";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { isDemoPayouts } from "@/lib/payouts";
import { AppShell } from "@/components/AppShell";

const STEPS: { icon: IconName; title: string; body: string }[] = [
  { icon: "qr", title: "Set the price in naira", body: "Type the amount on a keypad. You get a QR code and a link to share on WhatsApp." },
  { icon: "wallet", title: "Your customer scans and pays", body: "They scan with Phantom or Solflare and pay with any liquid Solana token. No wallet connect." },
  { icon: "swap", title: "One approval, one swap", body: "The token is swapped to USDC inside a single transaction. Thin tokens are blocked before they can pay." },
  { icon: "bank", title: "Naira lands in your bank", body: "PAJ Cash pays out the naira to your verified bank account. You never hold crypto." },
];

export default function HomePage() {
  const demo = isDemoPayouts();
  return (
    <AppShell
      wide
      right={<Link href="/merchant/signin" className={p.signIn}>Sign in</Link>}
    >
      <section className={p.hero}>
        <div className={p.copy}>
          <p className={p.eyebrow}>For shops, vendors and freelancers</p>
          <h1 className={p.title}>
            Price in naira.<br />
            <span className={p.mark}>Get paid in any token.</span><br />
            Naira lands in your bank.
          </h1>
          <p className={p.lead}>
            Show a QR code. Your customer pays with whatever Solana token they hold, in one approval. You receive naira in your bank account.
          </p>
          <div className={p.cta}>
            <Link href="/merchant/signup" className={p.btnDark}>Start accepting payments</Link>
            <a href="#how" className={p.btnLight}>How it works</a>
          </div>
          {demo && <div style={{ marginTop: 18 }}><DemoBadge text="Demo: naira payouts are simulated until PAJ Cash is connected" /></div>}
          <ul className={p.trust}>
            <li><Icon name="shield" size={18} />No wallet connect for buyers</li>
            <li><Icon name="shield" size={18} />Thin tokens blocked automatically</li>
            <li><Icon name="shield" size={18} />We never hold your funds</li>
          </ul>
        </div>

        <div className={p.phoneWrap} aria-hidden>
          <div className={p.phone}>
            <div className={p.grad}>
              <span className={p.gradLabel}>Received today · example</span>
              <div className={p.gradNum}><small>₦</small>265,000</div>
              <span className={p.gradSub}>Payouts to GTBank ••4821</span>
            </div>
            <div className={p.demoRows}>
              {[
                { t: "iPhone 12", w: "Today, 2:14 PM", a: "₦250,000", s: "Naira sent", c: p.sNaira },
                { t: "Phone case", w: "Today, 1:40 PM", a: "₦15,000", s: "Paid", c: p.sPaid },
                { t: "Charger", w: "Today, 12:05 PM", a: "₦8,500", s: "Waiting", c: p.sWait },
              ].map((r) => (
                <div key={r.t} className={p.demoRow}>
                  <span className={p.dot} />
                  <span className={p.rowMain}><b>{r.t}</b><i>{r.w}</i></span>
                  <span className={p.rowRight}><b>{r.a}</b><em className={r.c}>{r.s}</em></span>
                </div>
              ))}
            </div>
          </div>
          <p className={p.caption}>Example data, not a real shop</p>
        </div>
      </section>

      <section id="how" className={p.how}>
        <h2 className={p.h2}>How it works</h2>
        <ol className={p.steps}>
          {STEPS.map((s, i) => (
            <li key={s.title} className={p.step}>
              <span className={p.stepIcon}><Icon name={s.icon} size={22} /></span>
              <span className={p.stepNum}>0{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={p.buyer}>
        <div>
          <h2 className={p.h2}>Spend any token you hold</h2>
          <p className={p.lead} style={{ marginTop: 10 }}>
            Buyers don&apos;t swap or cash out first. Scan the shop&apos;s QR, approve once, done. Prices come from live CoinGecko data, and you&apos;re warned before paying with a token whose market is too thin.
          </p>
        </div>
        <div className={p.chips} aria-hidden>
          <span className={p.chipGo}>SOL · Can pay</span><span className={p.chipGo}>USDC · Can pay</span>
          <span className={p.chipCare}>BONK · Careful</span><span className={p.chipStop}>New launch · Can&apos;t pay</span>
        </div>
      </section>

      <section className={p.final}>
        <h2 className={p.h2}>Ready in about a minute</h2>
        <Link href="/merchant/signup" className={p.btnDark}>Create your merchant account</Link>
        {demo && <p className={p.fine}>Hackathon build. Naira payouts are simulated (Demo) until PAJ Cash is connected.</p>}
      </section>
    </AppShell>
  );
}
