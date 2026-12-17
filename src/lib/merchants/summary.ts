import type { Payment } from "@/lib/payments/types";
import { merchantStatus, type MerchantStatus } from "@/lib/payouts/status";

export type PaymentRowData = {
  id: string; fiatAmount: string; note?: string; createdAt: number; paidAt?: number;
  status: MerchantStatus;
  payout?: { status: string; bankName: string; accountLast4: string };
};

const WAT = "Africa/Lagos";
const dayKey = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: WAT });

export function summarize(payments: Payment[], now: number) {
  const rows: PaymentRowData[] = payments
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => ({
      id: p.id, fiatAmount: p.fiatAmount, ...(p.note ? { note: p.note } : {}), createdAt: p.createdAt,
      ...(p.paidAt ? { paidAt: p.paidAt } : {}),
      status: merchantStatus({ status: p.status, payout: p.pajOrder ? { status: p.pajOrder.status } : undefined }),
      ...(p.pajOrder ? { payout: { status: p.pajOrder.status, bankName: p.pajOrder.bankName, accountLast4: p.pajOrder.accountLast4 } } : {}),
    }));

  const today = dayKey(now);
  let receivedToday = 0, countToday = 0, inTransit = 0, needsAttention = 0;
  for (const p of payments) {
    if (p.status === "confirmed" && p.fiatCurrency === "ngn") {
      if (p.pajOrder?.status === "ERROR") needsAttention += 1;
      else if (p.pajOrder?.status !== "COMPLETED") inTransit += Number(p.fiatAmount);
    }
    if (p.status === "confirmed" && p.fiatCurrency === "ngn" && dayKey(p.paidAt ?? p.createdAt) === today) {
      receivedToday += Number(p.fiatAmount); countToday += 1;
    }
  }
  return { payments: rows, receivedToday, countToday, inTransit, needsAttention };
}
