import Link from "next/link";
import m from "./merchant.module.css";
import { Icon } from "../Icon";
import { StatusPill } from "./StatusPill";
import type { PaymentRowData } from "@/lib/merchants/summary";
import { formatNaira, formatWhen } from "@/lib/ui/format";

export function PaymentRow({ p, now }: { p: PaymentRowData; now: number }) {
  const paid = p.status === "paid" || p.status === "naira_sent";
  return (
    <Link href={`/merchant/payments/${p.id}`} className={m.row}>
      <span className={`${m.rowLogo} ${paid ? m.rowLogoPaid : ""}`}><Icon name={paid ? "check" : "qr"} size={22} strokeWidth={paid ? 2.6 : 1.8} /></span>
      <span className={m.rowMain}>
        <span className={m.rowTitle} style={{ display: "block" }}>{p.note || "Payment"}</span>
        <span className={m.rowSub} style={{ display: "block" }}>{formatWhen(p.paidAt ?? p.createdAt, now)}</span>
      </span>
      <span className={m.rowRight}>
        <span className={m.amt}>{formatNaira(p.fiatAmount)}</span>
        <StatusPill status={p.status} />
      </span>
    </Link>
  );
}
