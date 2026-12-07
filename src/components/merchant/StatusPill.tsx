import m from "./merchant.module.css";
import { STATUS_LABEL, type MerchantStatus } from "@/lib/payouts/status";

export function StatusPill({ status }: { status: MerchantStatus }) {
  return <span className={`${m.sp} ${m[`sp_${status}`]}`}><span className={m.spDot} />{STATUS_LABEL[status]}</span>;
}
