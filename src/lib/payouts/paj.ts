import * as paj from "@/lib/paj/client";
import type { PayoutsProvider, ResolveResult, OfframpOrderInput, OfframpOrder, WebhookEvent } from "./types";
import type { PayoutStatus } from "@/lib/payments/types";

export class PajPayouts implements PayoutsProvider {
  readonly mode = "paj" as const;

  async getBanks() {
    const banks = await paj.getBanks();
    return banks.map((b) => ({ code: b.code, name: b.name }));
  }

  async resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult> {
    try {
      const result = await paj.registerBankAccount({ bankCode: input.bankCode, accountNumber: input.accountNumber });
      return { ok: true, accountName: result.accountName };
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 400) return { ok: false, code: "NOT_FOUND" };
      if (status === 404) return { ok: false, code: "INVALID" };
      return { ok: false, code: "UNAVAILABLE" };
    }
  }

  async createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder> {
    const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
    const order = await paj.createOfframpOrder({
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      fiatAmount: parseFloat(input.fiatAmount),
      mint: input.mint,
      webhookUrl: `${origin}/api/webhooks/paj`,
      referenceId: input.referenceId,
      narration: input.narration,
    });
    return {
      orderId: order.id,
      depositAddress: order.address,
      tokenAmount: String(order.amount),
      fiatAmount: String(order.fiatAmount),
      accountName: order.accountName,
      status: (order.status as PayoutStatus) ?? "INIT",
    };
  }

  async getOrderStatus(order: { orderId: string; status: PayoutStatus }): Promise<PayoutStatus> {
    const result = await paj.getOfframpOrder(order.orderId);
    if (!result) return order.status;
    return (result.status as PayoutStatus) ?? order.status;
  }

  parseWebhook(rawBody: string, headers: { [k: string]: string | null | undefined }): WebhookEvent {
    const valid = paj.verifyWebhook(rawBody, {
      "x-paj-timestamp": headers["x-paj-timestamp"],
      "x-paj-signature": headers["x-paj-signature"],
    });
    if (!valid) throw new Error("INVALID_WEBHOOK_SIGNATURE");
    const payload = JSON.parse(rawBody) as paj.PajWebhookPayload;
    return {
      orderId: payload.id,
      referenceId: payload.referenceId,
      status: (payload.status as PayoutStatus) ?? "INIT",
    };
  }
}
