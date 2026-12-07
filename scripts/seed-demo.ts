// Seeds clearly-fake demo data into .data/ (file store) so every merchant screen can be rendered and screenshotted.
// Everything here is DEMO: a fake merchant, fake payments, a fake session token. Never run against a real deployment.
//   PAYMENTS_STORE=file PAYOUTS_MODE=mock pnpm tsx --conditions=react-server scripts/seed-demo.ts
import "./load-env";
import { nanoid } from "nanoid";
import { getStore } from "../src/lib/payments/store";
import { createSession, saveBank, indexPayment } from "../src/lib/merchants/service";
import type { Merchant } from "../src/lib/merchants/types";
import type { Payment, PayoutRecord } from "../src/lib/payments/types";
import { env } from "../src/config/env";

export const DEMO_SESSION = "demo-session-token-screenshots-0001";
const H = 3_600_000;

async function main() {
  const store = await getStore();
  let m: Merchant = { id: "demoMerchant0001", slug: "adebayo-gadgets", businessName: "Adebayo Gadgets", contact: "08031234567", contactKind: "phone", createdAt: Date.now() - 3 * 86_400_000 };
  await store.setKV(`merchant:${m.id}`, m);
  await store.setKV(`merchant-contact:${m.contact}`, m.id);
  m = await saveBank(m, { bankCode: "058", accountNumber: "0123454821" });
  await createSession(m.id, DEMO_SESSION);

  const now = Date.now();
  const base = (id: string, amount: string, note: string | undefined, createdAt: number, over: Partial<Payment>): Payment => ({
    id, merchantWallet: env.MERCHANT_WALLET, fiatCurrency: "ngn", fiatAmount: amount, usdcMint: env.USDC_MINT,
    usdcTargetAtomic: String(Math.ceil((Number(amount) / 1446.12) * 1e6)),
    rate: { fiatPerUsdc: "1446.12", source: "coingecko:/simple/price usd-coin", lastUpdatedAt: Math.floor(createdAt / 1000), fetchedAt: Math.floor(createdAt / 1000) },
    status: "created", createdAt, priceLockedUntil: createdAt + 600_000, expiresAt: now + 30 * 60_000, idempotencyKey: `seed-${id}`,
    attempts: [], merchantId: m.id, ...(note ? { note } : {}), ...over,
  });
  const payout = (status: PayoutRecord["status"], at: number): PayoutRecord => ({
    mode: "mock", orderId: `demo_${nanoid(8)}`, status, bankName: m.bankName!, accountLast4: "4821", accountName: m.accountName!, createdAt: at, updatedAt: at,
  });
  const sig = "5xDemoSigNotReal1111111111111111111111111111111111111111111111111111111111111111111";
  const list: Payment[] = [
    base("demoOpenPayment0000001", "15000", "Phone case", now - 20 * 60_000, {}),
    base("demoPaidPayment0000001", "250000", "iPhone 12", now - 2 * H, { status: "confirmed", paidAt: now - 2 * H + 90_000, paidSignature: sig, paidSlot: "312345678", paidAttemptId: "demoAttempt01", payout: payout("COMPLETED", now - 2 * H + 95_000) }),
    // createdAt in the future keeps the mock payout parked in INIT so the "Paid" state is stable for the render
    base("demoProcessing000000001", "8500", "Charger", now - 55 * 60_000, { status: "confirmed", paidAt: now - 50 * 60_000, paidSignature: sig, paidSlot: "312345690", payout: payout("INIT", now + 86_400_000) }),
    base("demoExpired00000000001", "4000", "Screen guard", now - 26 * H, { status: "expired", expiresAt: now - 25 * H }),
    base("demoFailedPayout000001", "12000", "Power bank", now - 27 * H, { status: "confirmed", paidAt: now - 27 * H, paidSignature: sig, paidSlot: "312300000", payout: payout("ERROR", now - 27 * H) }),
  ];
  for (const p of list) { await store.setPayment(p); await indexPayment(m.id, p.id); }
  console.log("seeded demo merchant", m.id, "session", DEMO_SESSION);
}
main();
