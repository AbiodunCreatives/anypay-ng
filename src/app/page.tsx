import Link from "next/link";
import p from "./page.module.css";
import { SiteNav } from "@/components/SiteNav";

/**
 * Hero photograph: generated for AnyPay (a Nigerian gadget shop, merchant showing a QR on a phone).
 * No stock licence. Photographic, no type or brand marks in the frame.
 */
export default function HomePage() {
  return (
    <div className={p.shell}>
      <SiteNav />
      <main id="main" className={p.hero}>
        <picture>
          <source
            type="image/webp"
            srcSet="/images/hero-shop-800.webp 800w, /images/hero-shop-1280.webp 1280w, /images/hero-shop-1920.webp 1920w"
            sizes="100vw"
          />
          <img
            className={p.bg}
            src="/images/hero-shop.jpg"
            alt="A shopkeeper in a Nigerian gadget shop shows a customer a payment QR code on her phone."
            width={1280}
            height={720}
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <div className={p.content}>
          <h1 className={p.h1}>Price in naira.<br />Get naira in your bank.</h1>
          <p className={p.lead}>Your customer pays with any Solana token, in one scan.</p>
          <div className={p.cta}>
            <Link href="/merchant/signup" className={p.btnPrimary}>Get started</Link>
            <Link href="/how-it-works" className={p.btnOutline}>How it works</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
