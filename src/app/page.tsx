import Link from "next/link";
import s from "@/components/ui.module.css";
import { AppShell } from "@/components/AppShell";
import { TokenLogo } from "@/components/TokenLogo";

const DEMO_TOKENS = [
  { sym: "SOL", name: "Solana", badge: "Can pay", cls: s.badgeGo },
  { sym: "USDC", name: "USD Coin", badge: "Can pay", cls: s.badgeGo },
  { sym: "BONK", name: "Bonk", badge: "Careful", cls: s.badgeCaution },
  { sym: "SORA", name: "New launch token", badge: "Can't pay", cls: s.badgeStop },
];

export default function HomePage() {
  return (
    <AppShell
      wide
      right={<Link href="/merchant/new" className={`${s.btn} ${s.btnGhost} ${s.btnAuto}`} style={{ height: 40, fontSize: 14 }}>Create a link</Link>}
    >
      <section className={s.landing}>
        <div>
          <p className={s.eyebrow}>Checkout for Nigerian merchants</p>
          <h1 className={s.display} style={{ marginTop: 12 }}>
            Price in naira.<br /><span className={s.gradientText}>Get paid in any token.</span>
          </h1>
          <p className={s.lead}>
            Send a payment link for ₦15,000. Your customer pays with whatever Solana token they hold, and you
            receive the exact amount in USDC, in one transaction.
          </p>
          <div className={s.ctaRow}>
            <Link href="/merchant/new" className={`${s.btn} ${s.btnPrimary}`}>Create a payment link →</Link>
            <a href="#how" className={`${s.btn} ${s.btnGhost}`}>How it works</a>
          </div>
          <div className={s.trust}>
            <span><span className={s.tick}>✓</span> Exact USDC to the merchant</span>
            <span><span className={s.tick}>✓</span> Thin tokens blocked automatically</span>
            <span><span className={s.tick}>✓</span> We never hold your funds</span>
          </div>
        </div>

        <div className={s.mock} aria-hidden>
          <div className={`${s.card} ${s.cardFlush}`}>
            <div className={s.hero}>
              <span className={s.merchant}><span className={s.merchantAvatar}>MP</span>Mama Put Lagos</span>
              <div className={s.amount}>₦15,000</div>
              <div className={s.amountSub}>Merchant gets the exact USDC</div>
            </div>
            <div className={s.section}>
              <div className={s.listHead}><span className={s.h2} style={{ fontSize: 15 }}>Pay with</span></div>
              <div className={s.mockTokens}>
                {DEMO_TOKENS.map((t) => (
                  <div key={t.sym} className={s.token} style={{ minHeight: 58, cursor: "default" }}>
                    <TokenLogo url={null} symbol={t.sym} size={34} />
                    <div className={s.tokenMain}>
                      <div className={s.tokenSym}>{t.sym}</div>
                      <div className={s.tokenName}>{t.name}</div>
                    </div>
                    <span className={`${s.badge} ${t.cls}`}>{t.badge}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="how" className={s.features}>
        <div className={s.feature}>
          <div className={s.featureIcon}>1</div>
          <div className={s.featureTitle}>Merchant sets a naira price</div>
          <p className={s.featureBody}>A live naira-to-USDC rate locks the exact USDC amount you will receive.</p>
        </div>
        <div className={s.feature}>
          <div className={s.featureIcon}>2</div>
          <div className={s.featureTitle}>Shopper picks a token and scans</div>
          <p className={s.featureBody}>Each token is checked for a live price and deep trading pools. No wallet connection: the shopper scans a Solana Pay QR and approves one payment in their wallet.</p>
        </div>
        <div className={s.feature}>
          <div className={s.featureIcon}>3</div>
          <div className={s.featureTitle}>Paid, verified on Solana</div>
          <p className={s.featureBody}>The token is exchanged and sent as USDC in one transaction, and only marked paid once confirmed on-chain.</p>
        </div>
      </section>
    </AppShell>
  );
}
