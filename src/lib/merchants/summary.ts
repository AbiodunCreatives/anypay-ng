import type { Payment, PublicPayout } from "@/lib/payments/types";
import { merchantStatus, type MerchantStatus } from "@/lib/payouts/status";
import { toPublicPayout } from "@/lib/payments/publicPayout";

export type PaymentRowData = {
  id: string; fiatAmount: string; note?: string; createdAt: number; paidAt?: number;
  status: MerchantStatus; payout?: PublicPayout;
};

const WAT = "Africa/Lagos";
const dayKey = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: WAT });

/** Pure: rows + "received today" (WAT calendar day, naira payments verified on-chain). */
export function summarize(payments: Payment[], now: number) {
  const rows: PaymentRowData[] = payments
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => ({
      id: p.id, fiatAmount: p.fiatAmount, ...(p.note ? { note: p.note } : {}), createdAt: p.createdAt,
      ...(p.paidAt ? { paidAt: p.paidAt } : {}),
      status: merchantStatus(p), ...(p.payout ? { payout: toPublicPayout(p.payout) } : {}),
    }));
  const today = dayKey(now);
  let receivedToday = 0, countToday = 0, inTransit = 0, needsAttention = 0;
  for (const p of payments) {
    if (p.status === "confirmed" && p.fiatCurrency === "ngn") {
      if (p.payout?.status === "ERROR") needsAttention += 1;
      else if (p.payout?.status !== "COMPLETED") inTransit += Number(p.fiatAmount);
    }
    if (p.status === "confirmed" && p.fiatCurrency === "ngn" && dayKey(p.paidAt ?? p.createdAt) === today) {
      receivedToday += Number(p.fiatAmount); countToday += 1;
    }
  }
  return { payments: rows, receivedToday, countToday, inTransit, needsAttention };
}
