"use client";
import { useState } from "react";
import s from "@/components/ui.module.css";

export function ReceiptActions() {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => window.print()}>Download receipt (PDF)</button>
      <button type="button" className={`${s.btn} ${s.btnGhost}`}
        onClick={async () => {
          try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
        }}>
        {copied ? "Link copied ✓" : "Copy receipt link"}
      </button>
    </>
  );
}
