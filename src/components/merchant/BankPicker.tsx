"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import m from "./merchant.module.css";
import { Icon } from "../Icon";
import { searchBanks } from "@/lib/payouts/banks";
import type { Bank } from "@/lib/payouts/types";

function hue(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export function BankLogo({ name }: { name: string }) {
  return <span className={m.bankLogo} style={{ background: `hsl(${hue(name)} 45% 38%)` }} aria-hidden>{name.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase()}</span>;
}

/** Bottom sheet with a searchable bank list. */
export function BankPicker({ banks, selected, onSelect, onClose }: {
  banks: Bank[]; selected?: string; onSelect: (b: Bank) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const list = useMemo(() => searchBanks(banks, q), [banks, q]);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className={m.scrim} onClick={onClose}>
      <div className={m.sheet} role="dialog" aria-modal="true" aria-label="Choose your bank" onClick={(e) => e.stopPropagation()}>
        <span className={m.grab} />
        <div className={m.sectionHead}>
          <h2 className={m.h2}>Choose your bank</h2>
          <button type="button" className={m.roundBtn} style={{ width: 40, height: 40, boxShadow: "none", background: "#eef0f2" }} onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <input ref={ref} className={m.input} placeholder="Search banks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search banks" />
        <div className={m.sheetList} role="listbox" aria-label="Banks">
          {list.length === 0 && <p className={m.empty}>No bank matches “{q}”.</p>}
          {list.map((b) => (
            <button key={b.code} type="button" role="option" aria-selected={b.code === selected}
              className={`${m.bankOpt} ${b.code === selected ? m.bankOptOn : ""}`} onClick={() => onSelect(b)}>
              <BankLogo name={b.name} />{b.name}
              {b.code === selected && <span style={{ marginLeft: "auto" }}><Icon name="check" size={20} strokeWidth={2.6} /></span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
