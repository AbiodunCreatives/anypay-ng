import { createHash } from "node:crypto";
import type { PayoutStatus } from "@/lib/payments/types";
import { DEMO_BANKS } from "./banks";
import type { PayoutsProvider, ResolveResult, RegisterResult, OfframpOrderInput, OfframpOrder, WebhookEvent } from "./types";

const DEMO_NAMES = [
  "ADEBAYO GADGETS LTD", "FUNKE ADEYEMI", "OLUWASEUN BAKARE", "MAMA PUT KITCHEN ENTERPRISES",
  "CHIDI OKAFOR", "TEMITOPE ADEWALE", "IBRAHIM MUSA STORES", "NGOZI EZE",
];

/** How long a simulated payout sits in PROCESSING before COMPLETED (ms). */
export const MOCK_PROCESSING_MS = 1_000;
export const MOCK_COMPLETE_MS = 8_000;

export function mockAccountName(accountNumber: string): string {
  const h = createHash("sha256").update(accountNumber).digest();
  return DEMO_NAMES[h[0] % DEMO_NAMES.length];
}

/** Deterministic demo behaviour: `…0000` is not found, `…9999` simulates the bank lookup being down. */
export function mockResolve(bankCode: string, accountNumber: string): ResolveResult {
  if (!DEMO_BANKS.some((b) => b.code === bankCode) || !/^\d{10}$/.test(accountNumber)) return { ok: false, code: "INVALID" };
  if (accountNumber.endsWith("0000")) return { ok: false, code: "NOT_FOUND" };
  if (accountNumber.endsWith("9999")) return { ok: false, code: "UNAVAILABLE" };
  return { ok: true, accountName: mockAccountName(accountNumber) };
}

export function mockStatusAt(createdAt: number, now: number): PayoutStatus {
  const age = now - createdAt;
  if (age >= MOCK_COMPLETE_MS) return "COMPLETED";
  if (age >= MOCK_PROCESSING_MS) return "PROCESSING";
  return "INIT";
}

export class MockPayouts implements PayoutsProvider {
  readonly mode = "mock" as const;

  async getBanks() { return DEMO_BANKS; }

  async resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult> {
    await new Promise((r) => setTimeout(r, 450));
    return mockResolve(input.bankCode, input.accountNumber);
  }

  async registerBankAccount(input: { bankCode: string; accountNumber: string }): Promise<RegisterResult> {
    const r = mockResolve(input.bankCode, input.accountNumber);
    if (!r.ok) return r;
    return { ok: true, accountName: r.accountName, depositAddress: "DEMO-NO-REAL-ADDRESS" };
  }

  async createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder> {
    const r = mockResolve(input.bankCode, input.accountNumber);
    if (!r.ok) throw new Error(`PAYOUT_${r.code}`);
    return {
      orderId: `demo_${createHash("sha256").update(input.referenceId).digest("hex").slice(0, 12)}`,
      depositAddress: "DEMO-NO-REAL-ADDRESS",
      accountName: r.accountName,
      status: "INIT",
    };
  }

  async getOrderStatus(order: { orderId: string; status: PayoutStatus; createdAt: number }, now: number) {
    return mockStatusAt(order.createdAt, now);
  }

  parseWebhook(): WebhookEvent {
    throw new Error("WEBHOOK_NOT_AVAILABLE_IN_MOCK_MODE");
  }
}
