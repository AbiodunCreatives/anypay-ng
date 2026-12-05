"use client";
import { useState } from "react";
import m from "./merchant.module.css";
import { Icon } from "../Icon";
import { PaymentRow } from "./PaymentRow";
import { matchesFilter, type StatusFilter } from "@/lib/payouts/status";
import type { PaymentRowData } from "@/lib/merchants/summary";

const FILTERS: { key: StatusFilter; label: string }[] = [{ key: "all", label: "All" }, { key: "open", label: "Open" }, { key: "paid", label: "Paid" }];

export function PaymentList({ payments, limit }: { payments: PaymentRowData[]; limit?: number }) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [now] = useState(() => Date.now());
  const shown = payments.filter((p) => matchesFilter(p.status, filter)).slice(0, limit);
  return (
    <>
      <div className={m.seg} role="tablist" aria-label="Filter payments">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} className={`${m.segBtn} ${filter === f.key ? m.segOn : ""}`} onClick={() => setFilter(f.key)}>{f.label}</button>
        ))}
      </div>
      <div className={`${m.card} ${m.cardTight}`}>
        {shown.length === 0 ? (
          <div className={m.empty}>
            <div className={m.emptyIcon}><Icon name="qr" /></div>
            <b style={{ color: "var(--ink)" }}>{payments.length === 0 ? "No payments yet" : `No ${filter} payments`}</b>
            <p className={m.small} style={{ marginTop: 4 }}>{payments.length === 0 ? "Tap New payment to create your first QR." : "Try another filter."}</p>
          </div>
        ) : (
          <div className={m.rows}>{shown.map((p) => <PaymentRow key={p.id} p={p} now={now} />)}</div>
        )}
      </div>
    </>
  );
}
