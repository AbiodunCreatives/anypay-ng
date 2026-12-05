import type { PaymentStatus } from "@/lib/payments/stateMachine";
import type { PayoutStatus } from "@/lib/payments/types";

/** What the merchant sees. Pure; safe on the client. */
export type MerchantStatus = "waiting" | "paid" | "naira_sent" | "failed" | "expired";
export type StatusFilter = "all" | "open" | "paid";

export const STATUS_LABEL: Record<MerchantStatus, string> = {
  waiting: "Waiting",
  paid: "Paid",
  naira_sent: "Naira sent",
  failed: "Failed",
  expired: "Expired",
};

export function merchantStatus(payment: { status: PaymentStatus; payout?: { status: PayoutStatus } | null }): MerchantStatus {
  switch (payment.status) {
    case "confirmed":
      if (payment.payout?.status === "COMPLETED") return "naira_sent";
      if (payment.payout?.status === "ERROR") return "failed";
      return "paid";
    case "failed": return "failed";
    case "expired": return "expired";
    default: return "waiting";
  }
}

export function matchesFilter(status: MerchantStatus, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "open") return status === "waiting";
  return status === "paid" || status === "naira_sent";
}

/** Steps for the live timeline on the merchant and buyer pages. */
export type TimelineStep = { label: string; state: "done" | "active" | "todo" | "error" };

export function merchantTimeline(status: MerchantStatus): TimelineStep[] {
  const labels = ["Waiting for payment", "Payment confirmed on Solana", status === "naira_sent" ? "Naira sent to your bank" : "Naira on its way to your bank"];
  const at = status === "naira_sent" ? 3 : status === "paid" ? 2 : status === "waiting" ? 0 : status === "failed" ? 2 : 0;
  return labels.map((label, i) => {
    if (status === "failed" && i === 2) return { label: "Payout needs attention", state: "error" as const };
    if (i < at) return { label, state: "done" as const };
    if (i === at) return { label, state: "active" as const };
    return { label, state: "todo" as const };
  });
}
