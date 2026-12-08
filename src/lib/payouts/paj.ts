import { createHmac } from "node:crypto";
import type { PayoutStatus } from "@/lib/payments/types";
import type {
  PayoutsProvider,
  Bank,
  ResolveResult,
  OfframpOrderInput,
  OfframpOrder,
  WebhookEvent,
} from "./types";

/** PAJ Cash v2 — https://api.paj.cash/pub/v2 */
export class PajPayouts implements PayoutsProvider {
  readonly mode = "paj" as const;

  constructor(
    private readonly apiKey: string,
    private readonly webhookSecret: string,
    private readonly baseUrl: string,
    private readonly usdcMint: string,
    private readonly webhookUrl: string,
  ) {}

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        "x-api-key": this.apiKey,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`PAJ_HTTP_${res.status}: ${text}`);
    }
    return res.json() as Promise<T>;
  }

  async getBanks(): Promise<Bank[]> {
    // PAJ GET /bank → { data: [{ code, name }] }
    const data = await this.req<{ data: { code: string; name: string }[] }>("GET", "/bank");
    return data.data.map((b) => ({ code: b.code, name: b.name }));
  }

  async resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult> {
    try {
      const data = await this.req<{ accountName: string }>("POST", "/bank-account/resolve", {
        bankCode: input.bankCode,
        accountNumber: input.accountNumber,
      });
      return { ok: true, accountName: data.accountName };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("PAJ_HTTP_404")) return { ok: false, code: "NOT_FOUND" };
      if (msg.includes("PAJ_HTTP_503") || msg.includes("PAJ_HTTP_502")) return { ok: false, code: "UNAVAILABLE" };
      if (msg.includes("PAJ_HTTP_422") || msg.includes("PAJ_HTTP_400")) return { ok: false, code: "INVALID" };
      return { ok: false, code: "UNAVAILABLE" };
    }
  }

  async createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder> {
    const data = await this.req<{
      orderId: string;
      address: string;
      accountName: string;
      status: string;
    }>("POST", "/offramp", {
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      currency: "NGN",
      fiatAmount: input.fiatAmount,
      mint: this.usdcMint,
      chain: "SOLANA",
      webhookURL: this.webhookUrl,
      referenceId: input.referenceId,
    });

    return {
      orderId: data.orderId,
      depositAddress: data.address,
      accountName: data.accountName,
      status: mapPajStatus(data.status),
    };
  }

  async getOrderStatus(
    order: { orderId: string; status: PayoutStatus; createdAt: number },
    _now: number,
  ): Promise<PayoutStatus> {
    // PAJ is webhook-driven; poll as a fallback for status checks
    try {
      const data = await this.req<{ status: string }>("GET", `/offramp/${order.orderId}`);
      return mapPajStatus(data.status);
    } catch {
      // If the poll fails, return the last known status rather than crashing
      return order.status;
    }
  }

  parseWebhook(rawBody: string, signature: string | null): WebhookEvent {
    if (!signature) throw new Error("PAJ_WEBHOOK_NO_SIGNATURE");

    // PAJ signs the raw body with HMAC-SHA256 using the webhook secret
    const expected = createHmac("sha256", this.webhookSecret)
      .update(rawBody)
      .digest("hex");

    // Constant-time comparison
    const sigBuf = Buffer.from(signature, "hex");
    const expBuf = Buffer.from(expected, "hex");
    if (
      sigBuf.length !== expBuf.length ||
      !sigBuf.equals(expBuf)
    ) {
      throw new Error("PAJ_WEBHOOK_INVALID_SIGNATURE");
    }

    const payload = JSON.parse(rawBody) as { orderId: string; status: string };
    return { orderId: payload.orderId, status: mapPajStatus(payload.status) };
  }
}

function mapPajStatus(raw: string): PayoutStatus {
  switch (raw?.toUpperCase()) {
    case "INIT":        return "INIT";
    case "PROCESSING":  return "PROCESSING";
    case "COMPLETED":
    case "SUCCESS":     return "COMPLETED";
    case "ERROR":
    case "FAILED":
    case "REVERSED":    return "ERROR";
    default:            return "INIT";
  }
}
