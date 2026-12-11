import type { PayoutRecord, PublicPayout } from "./types";

export function toPublicPayout(p: PayoutRecord): PublicPayout {
  return { status: p.status, bankName: p.bankName, accountLast4: p.accountLast4 };
}
