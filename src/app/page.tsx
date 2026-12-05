import Link from "next/link";
import p from "./page.module.css";
import { Icon } from "@/components/Icon";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { isDemoPayouts } from "@/lib/payouts";

const GITHUB = "https://github.com/AbiodunCreatives/anypay-ng";
const COINGECKO = "https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral";

/** Decorative QR-like pattern. Not a scannable code. */
function QrArt() {
  const cells = "1110111011101110110100110101011010110001011110100111010011001010111101011110101".split("");
  return (
    <svg viewBox="0 0 90 90" className={p.qrArt} aria-hidden>
      <rect width="90" height="90" rx="10" fill="#fff" />
      {[[8, 8], [58, 8], [8, 58]].map(([x, y]) => (
        <g key={`${x}${y}`}><rect x={x} y={y} width="24" height="24" rx="5" fill="#0c0d10" /><rect x={x + 5} y={y + 5} width="14" height="14" rx="3" fill="#fff" /><rect x={x + 8} y={y + 8} width="8" height="8" rx="2" fill="#0c0d10" /></g>
      ))}
      {cells.map((c, i) => c === "1" && (i % 9) * 6 + 36 < 84 ? <rect key={i} x={36 + (i % 8) * 6} y={36 + Math.floor(i / 8) * 6} width="4.4" height="4.4" rx="1.2" fill="#0c0d10" /> : null)}
    </svg>
  );
}


/** Abstract lime "spiral": nested rotated rounded squares. Pure SVG, decorative. */
function Spiral() {
  const shades = ["#1f5a0e", "#2f7d12", "#4a9a16", "#6fb81e", "#8fd02a", "#b4e44a", "#d6f58a"];
  return (
    <svg viewBox="0 0 400 400" className={p.spiral} aria-hidden>
      <defs><radialGradient id="sp" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#f4ffc8" /><stop offset="1" stopColor="#8fd02a" /></radialGradient></defs>
      <g transform="translate(200 200)">
        {Array.from({ length: 16 }, (_, i) => {
          const size = 340 - i * 19;
          return <rect key={i} x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.22} transform={`rotate(${i * 11})`} fill={shades[i % shades.length]} stroke="#12390a" strokeOpacity=".25" strokeWidth="1.5" opacity={0.96} />;
        })}
        <circle r="26" fill="url(#sp)" />
      </g>
    </svg>
  );
}

function MiniRows() {
  const rows = [["iPhone 12", "₦250,000", "Naira sent"], ["Phone case", "₦15,000", "Paid"], ["Charger", "₦8,500", "Waiting"]];
  return (
    <div className={p.rows}>
      {rows.map(([t, a, st]) => (
        <div key={t} className={p.miniRow}><span className={p.miniDot} /><span className={p.miniMain}><b>{t}</b><i>{a}</i></span><em className={p.miniPill}>{st}</em></div>
      ))}
    </div>
  );
}

const USE_CASES = [
  { tag: "Example", title: "A gadget shop", body: "Price a phone at ₦250,000, show the QR on the counter. The buyer pays with whatever they hold." },
  { tag: "Example", title: "An event or merch seller", body: "Share one link on WhatsApp or print the QR. Every ticket or shirt settles in naira." },
  { tag: "Example", title: "A freelancer", body: "Send a payment link to a client who holds random tokens. You get naira, not a swap to do." },
];

const STEPS = [
  { n: "1", title: "Merchant signs up and adds a bank", body: "No password. Add your bank and see the account name before you save." },
  { n: "2", title: "Create a naira price QR", body: "Type the amount. You get a QR code and a link to share on WhatsApp." },
  { n: "3", title: "Buyer scans, merchant gets naira", body: "They pay with any token in one approval. PAJ Cash sends naira to your bank." },
];

export default function HomePage() {
  const demo = isDemoPayouts();
  return (
    <div className={p.outer}>
      <div className={p.page}>
        <header className={p.nav}>
          <Link href="/" className={p.logo} aria-label="AnyPay home"><span className={p.logoMark}>A</span>AnyPay</Link>
          <nav className={p.navCenter} aria-label="Sections">
            <a href="#tools">Platform</a><a href="#why">Why AnyPay</a><a href="#how">How it works</a><a href="#who">Who it&apos;s for</a>
          </nav>
          <nav className={p.navRight} aria-label="Account">
            <Link href="/merchant/signin" className={p.pillOutlineDark}>Log in</Link>
            <Link href="/merchant/signup" className={p.pillDarkSm}>Sign up</Link>
          </nav>
        </header>

        {demo && <div className={p.demoRow}><DemoBadge text="Demo: naira payouts are simulated until PAJ Cash is connected" /></div>}

        <section className={p.hero}>
          <h1 className={p.h1}>Price in naira.<br />Get paid in any token.</h1>
          <p className={p.lead}>Show a QR code. Your customer pays with whatever Solana token they hold, in one approval. Naira lands in your bank account.</p>
          <div className={`${p.ctaRow} ${p.ctaCenter}`}>
            <Link href="/merchant/signup" className={p.pillDark}>Get started</Link>
            <a href="#how" className={p.pillOutlineDark}>How it works</a>
          </div>
          <div className={p.orbitWrap} aria-hidden>
            <span className={p.orbit} /><span className={`${p.orbit} ${p.orbit2}`} />
            <Spiral />
            <div className={`${p.floatCard} ${p.fcA}`}><small>Demo · example</small><b>₦15,000</b><i>Paid with SOL</i></div>
            <div className={`${p.floatCard} ${p.fcB}`}><small>Naira to bank</small><b>₦250,000</b><i>Demo payout</i></div>
            <div className={`${p.floatCard} ${p.fcC}`}><span className={p.qrMini}><QrArt /></span><small>Scan to pay</small></div>
          </div>
          <div className={p.techStrip} aria-label="Built on">
            <span>Solana Pay</span><span>Jupiter</span><span>PAJ Cash</span><span>CoinGecko</span>
          </div>
        </section>

        <section className={`${p.section} ${p.center} ${p.connect}`} aria-labelledby="connect">
          <span className={`${p.tilt} ${p.tiltA}`}>Any token</span>
          <span className={`${p.tilt} ${p.tiltB}`}><Icon name="qr" size={22} /></span>
          <span className={`${p.tilt} ${p.tiltC}`}><i className={p.dotG} />Naira in<br /><i className={p.dotR} />Tokens out</span>
          <h2 id="connect" className={`${p.h2} ${p.h2Big}`}>Connecting every token to naira in your bank</h2>
        </section>

        <section id="tools" className={p.section} aria-labelledby="tools-h">
          <div className={p.sectionHead}>
            <h2 id="tools-h" className={p.h2}>Smarter tools for<br />shop payments</h2>
            <p className={p.muted}>Create a QR in seconds, watch it get paid, and see the naira arrive. All the screens below are demo illustrations.</p>
          </div>
          <div className={p.toolsCols}>
            {[["qr", "Payment links and QR", "Type the naira price. Share the QR or the link."], ["bank", "Naira to your bank", "Payouts through PAJ Cash to your verified account."], ["list", "Payment tracking", "Waiting, Paid, Naira sent. Receipts for every sale."]].map(([i, t, b]) => (
              <div key={t} className={p.toolCol}><span className={p.toolIcon}><Icon name={i as "qr"} size={18} /></span><h3 className={p.h3}>{t}</h3><p className={p.small}>{b}</p></div>
            ))}
          </div>
          <div className={p.toolsCards}>
            <div className={p.toolCard}><div className={p.tcPhone}><QrArt /><b>₦15,000</b><small>Pay with any token · Demo</small></div></div>
            <div className={p.toolCard}><div className={p.tcGlossy}><small>Naira received · Demo</small><b>₦250,000</b><i>Sent to your bank</i></div></div>
            <div className={p.toolCard}><MiniRows /><span className={p.tcTag}>Demo</span></div>
          </div>
        </section>

        <section id="how" className={`${p.section} ${p.center}`} aria-labelledby="how-h">
          <h2 id="how-h" className={`${p.h2} ${p.h2Big}`}>Three simple steps<br />to get started</h2>
          <p className={p.mutedC}>Set up once on your phone. After that, every sale is a number and a scan.</p>
          <a href="#why" className={p.redArrow} aria-label="See why shops choose AnyPay"><Icon name="down" size={20} /></a>
          <ol className={p.carousel}>
            {STEPS.map((st, i) => (
              <li key={st.n} className={`${p.slide} ${i === 1 ? p.slideDark : ""}`}>
                <div className={p.slideVis} aria-hidden>
                  {i === 0 && <div className={p.vis1}><span>Business name</span><span>Email or phone</span><span>Your bank ✓</span></div>}
                  {i === 1 && <div className={p.vis2}><QrArt /><b>₦250,000</b></div>}
                  {i === 2 && <div className={p.vis3}><span className={p.tokenRow}><u>SOL</u><u>USDC</u><u>BONK</u><u>JUP</u></span><b>Paid ✓</b><small>Naira sent · Demo</small></div>}
                </div>
                <p className={p.caption}><span className={p.stepN}>{st.n}</span><span><b>{st.title}</b><br />{st.body}</span></p>
              </li>
            ))}
          </ol>
        </section>

        <section className={p.section} aria-labelledby="why">
          <div className={p.sectionHead}>
            <h2 id="why" className={p.h2}>Why shops<br />choose AnyPay</h2>
            <p className={p.muted}>One QR code for every buyer. No wallet connect, no swapping first, and naira in your own bank account.</p>
          </div>

          <div className={p.bento}>
            <article className={`${p.card} ${p.cardBig}`}>
              <span className={p.chip}>Price in naira</span>
              <div className={p.bigNum} aria-label="Example price: 250,000 naira"><small>₦</small>250,000</div>
              <svg className={p.curve} viewBox="0 0 300 80" preserveAspectRatio="none" aria-hidden><path d="M0 70 C40 66 60 40 100 44 S160 62 200 30 S260 10 300 6" fill="none" stroke="#2fbf71" strokeWidth="3" strokeLinecap="round" /><path d="M0 70 C40 66 60 40 100 44 S160 62 200 30 S260 10 300 6 V80 H0Z" fill="url(#g)" opacity=".5" /><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2fbf71" stopOpacity=".35" /><stop offset="1" stopColor="#2fbf71" stopOpacity="0" /></linearGradient></defs></svg>
              <div className={p.bigBottom}>
                <div><h3 className={p.h3}>Price in naira. Paid in any token.</h3><p className={p.small}>Illustration, not real data.</p></div>
                <QrArt />
              </div>
            </article>

            <article className={`${p.card} ${p.cardForecast}`}>
              <h3 className={p.h3}>Live pricing</h3>
              <p className={p.small}>Quotes use live CoinGecko prices, locked for a few minutes so the buyer sees one fair amount.</p>
              <div className={p.forecastBottom}>
                <a href="#how" className={p.pillDarkSm}>Learn more</a>
                <svg viewBox="0 0 70 40" className={p.bars} aria-hidden>{[14, 22, 18, 30, 38].map((h, i) => <rect key={i} x={i * 14} y={40 - h} width="9" height={h} rx="3" fill={i === 4 ? "#ff6a2b" : "#ffc7a8"} />)}</svg>
              </div>
            </article>

            <article className={`${p.card} ${p.cardBlue}`}>
              <h3 className={p.h3W}>Safe by default</h3>
              <p className={p.smallW}>Tokens with thin markets are blocked before the buyer pays.</p>
              <span className={p.uiChip}><Icon name="shield" size={16} />Liquidity check passed · Demo</span>
            </article>

            <article className={`${p.card} ${p.cardLime}`}>
              <Icon name="wallet" size={28} />
              <h3 className={p.h3}>No wallet connect</h3>
              <p className={p.small}>Buyers scan with Phantom or Solflare and approve once. Nothing to connect.</p>
            </article>

            <article className={`${p.card} ${p.cardWide}`}>
              <Icon name="bank" size={28} />
              <div><h3 className={p.h3}>Naira to your bank via PAJ Cash</h3><p className={p.small}>Verify your account once. Payouts go to that account only.</p></div>
            </article>
            <article className={`${p.card} ${p.cardWide}`}>
              <Icon name="download" size={28} />
              <div><h3 className={p.h3}>Receipts and status you can trust</h3><p className={p.small}>See Paid on your screen before you hand over the goods. Every payment gets a receipt.</p></div>
            </article>
          </div>
        </section>

        <section className={`${p.section} ${p.center}`} aria-labelledby="who">
          <div className={p.avatars} aria-hidden>
            {["SOL", "USDC", "BONK", "+"].map((t) => <span key={t} className={p.avatar}>{t}</span>)}
          </div>
          <h2 id="who" className={`${p.h2} ${p.h2Big}`}>Built for shops that sell<br />to crypto holders</h2>
          <p className={p.mutedC}>Three examples of who it is for. These are illustrations, not customers.</p>
          <div className={p.useGrid}>
            {USE_CASES.map((u) => (
              <article key={u.title} className={p.useCard}>
                <span className={p.chip}>{u.tag}</span>
                <h3 className={p.h3}>{u.title}</h3>
                <p className={p.small}>{u.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={p.cta} aria-labelledby="cta">
          <svg className={p.ctaLines} viewBox="0 0 600 300" preserveAspectRatio="none" aria-hidden>
            <path d="M-20 260 C140 120 300 320 460 140 S620 60 640 20" fill="none" stroke="#fff" strokeOpacity=".16" />
            <path d="M-20 300 C120 180 320 330 480 190 S600 120 640 90" fill="none" stroke="#fff" strokeOpacity=".12" />
            <path d="M-20 200 C160 60 280 260 440 90 S600 20 640 -20" fill="none" stroke="#fff" strokeOpacity=".1" />
          </svg>
          <div className={p.ctaCopy}>
            <h2 id="cta" className={p.ctaH}>Start accepting any token today</h2>
            <p className={p.ctaSub}>Set up in about a minute. No password, no wallet connect, naira in your bank.</p>
            <div className={p.ctaRow}>
              <Link href="/merchant/signup" className={p.pillOrange}>Create a payment link</Link>
              <a href="#how" className={p.pillOutline}>See how it works</a>
            </div>
          </div>
          <div className={p.cards} aria-hidden>
            <div className={`${p.pay} ${p.payOrange}`}><span>Demo · illustration</span><b>₦15,000</b><i>Paid with <u>SOL</u></i></div>
            <div className={`${p.pay} ${p.payBlue}`}><span>Demo · illustration</span><b>₦250,000</b><i>Paid with <u>USDC</u> <u>BONK</u></i></div>
            <span className={p.float}>Demo data</span>
          </div>
        </section>

        <footer className={p.footer}>
          <div className={`${p.footCard} ${p.footStart}`}>
            <h2 className={p.h3}>Try the demo today</h2>
            <p className={p.small}>Create a merchant account in a minute. Payouts are simulated.</p>
            <Link href="/merchant/signup" className={p.pillDark}>Create a payment link</Link>
          </div>
          <div className={p.footCard}>
            <h3 className={p.footH}>AnyPay</h3>
            <ul className={p.footLinks}>
              <li><a href="#how">How it works</a></li>
              <li><a href="#why">Why AnyPay</a></li>
              <li><Link href="/merchant/signup">For merchants</Link></li>
              <li><Link href="/merchant/signin">Sign in</Link></li>
              <li><a href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a></li>
              <li><a href={COINGECKO} target="_blank" rel="noopener noreferrer">Data by CoinGecko API</a></li>
            </ul>
          </div>
          <p className={p.legal}>Hackathon build. Naira payouts are simulated (Demo) until PAJ Cash is connected. Buyers pay with Solana tokens; AnyPay never holds funds.</p>
        </footer>
      </div>
    </div>
  );
}
