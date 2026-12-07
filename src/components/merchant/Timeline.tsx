import m from "./merchant.module.css";
import { Icon } from "../Icon";
import type { TimelineStep } from "@/lib/payouts/status";

export function Timeline({ steps, subs }: { steps: TimelineStep[]; subs?: Partial<Record<number, string>> }) {
  return (
    <ol className={m.tl} aria-label="Payment progress">
      {steps.map((s, i) => (
        <li key={i} className={`${m.tlItem} ${s.state === "done" ? m.tlDone : s.state === "active" ? m.tlActive : s.state === "error" ? m.tlError : ""}`}
          aria-current={s.state === "active" ? "step" : undefined}>
          <span className={m.tlDot}>{s.state === "done" ? <Icon name="check" size={14} strokeWidth={3} /> : s.state === "error" ? <Icon name="close" size={13} strokeWidth={3} /> : null}</span>
          <span>{s.label}{subs?.[i] && <span className={m.tlSub} style={{ display: "block" }}>{subs[i]}</span>}</span>
        </li>
      ))}
    </ol>
  );
}
