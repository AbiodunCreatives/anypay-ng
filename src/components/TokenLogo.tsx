"use client";
import { useState } from "react";
import s from "./ui.module.css";

// Images only from hosts allowed by the CSP (next.config.ts img-src). Anything else falls back to initials.
const ALLOWED_HOSTS = new Set(["coin-images.coingecko.com", "assets.geckoterminal.com"]);

const SOL_LOGO = "https://coin-images.coingecko.com/coins/images/4128/large/solana.png";
const USDC_LOGO = "https://coin-images.coingecko.com/coins/images/6319/large/usdc.png";

export function safeLogoUrl(url: string | null, symbol: string): string | null {
  if (!url) {
    if (symbol === "SOL") return SOL_LOGO;
    if (symbol === "USDC") return USDC_LOGO;
    return null;
  }
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

function hue(symbol: string): number {
  let h = 0;
  for (const ch of symbol) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export function TokenLogo({ url, symbol, size = 40 }: { url: string | null; symbol: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const src = broken ? null : safeLogoUrl(url, symbol);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- allowlisted remote logo, no optimiser needed
      <img src={src} alt="" width={size} height={size} className={s.logo40} style={{ width: size, height: size }}
        onError={() => setBroken(true)} referrerPolicy="no-referrer" loading="lazy" />
    );
  }
  return (
    <span className={s.logo40} aria-hidden
      style={{ width: size, height: size, background: `hsl(${hue(symbol)} 55% 52%)` }}>
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}
