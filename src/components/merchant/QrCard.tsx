"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import m from "./merchant.module.css";

/** QR with the brand mark in the middle (error correction H keeps it scannable). Generated in the browser. */
export function QrCard({ url, label, brand }: { url: string; label: string; brand: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: "H", color: { dark: "#0c0d10", light: "#ffffff" } })
      .then((d) => { if (live) setSrc(d); }).catch(() => { if (live) setSrc(null); });
    return () => { live = false; };
  }, [url]);
  return (
    <div className={`${m.card} ${m.qrCard}`}>
      <div className={m.qrWrap}>
        {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated locally */}
        {src ? <img src={src} alt={`QR code to pay ${brand}`} /> : <span className={m.spin} aria-label="Loading QR" />}
        {src && <span className={m.qrLogo} aria-hidden>R</span>}
      </div>
      <div className={m.qrBrand}>{brand}</div>
      <div className={m.qrLabel}>{label}</div>
    </div>
  );
}
