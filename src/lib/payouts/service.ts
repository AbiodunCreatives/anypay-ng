import "server-only";
// PAJ-based flow: payout status is updated via webhook (see /api/webhooks/paj).
// This module is kept as a stub so existing imports don't break during migration.
// The payout route (/api/payments/[id]/payout) calls getPayouts().getOrderStatus() directly.
export {};
