import { createHmac, timingSafeEqual } from "node:crypto";
import type { PayoutStatus } from "@/lib/payments/types";
import type {
  PayoutsProvider,
  Bank,
  ResolveResult,
  RegisterResult,
  OfframpOrderInput,
  OfframpOrder,
  WebhookEvent,
} from "./types";

/**
 * PAJ Cash v2: https://docs.paj.cash (base https://api.paj.cash/pub/v2, header x-api-key).
 *
 *   GET  /bank                 supported banks
 *   POST /bank-account         confirm + register an account → { accountName, address }
 *   POST /offramp              fixed-amount order → { id, address, amount, … }; send the tokens to `address`
 *   GET  /transaction/{id}     order status: INIT → PROCESSING → COMPLETED | ERROR
 *
 * referenceId is NOT deduplicated by PAJ (a resend opens a second order), so the caller guards order creation.
 */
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
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}${path}`, {
      method,
      headers: {
        "x-api-key": this.apiKey,
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`PAJ_HTTP_${res.status}: ${text.slice(0, 300)}`);
    }
    return res.json() as Promise<T>;
  }

  async getBanks(): Promise<Bank[]> {
    const data = await this.req<{ id: string; name: string; code: string; logo?: string | null }[]>("GET", "/bank");
    return data.map((b) => ({ code: b.code, name: b.name, logo: b.logo ?? undefined }));
  }

  /** Registering the same account again returns the same record, so this doubles as the account-name lookup. */
  async registerBankAccount(input: { bankCode: string; accountNumber: string }): Promise<RegisterResult> {
    try {
      const data = await this.req<{ id: string; accountName: string; accountNumber: string; address: string }>(
        "POST", "/bank-account", { bankCode: input.bankCode, accountNumber: input.accountNumber },
      );
      return { ok: true, accountName: data.accountName, depositAddress: data.address };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith("PAJ_HTTP_400") || msg.startsWith("PAJ_HTTP_404")) return { ok: false, code: "NOT_FOUND" };
      console.error("[paj] register bank account failed", msg);
      return { ok: false, code: "UNAVAILABLE" };
    }
  }

  async resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult> {
    const r = await this.registerBankAccount(input);
    if (!r.ok) return r;
    return { ok: true, accountName: r.accountName };
  }

  async createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder> {
    const fiatAmount = Number(input.fiatAmount);
    if (!Number.isFinite(fiatAmount) || fiatAmount <= 0) throw new Error("PAJ_INVALID_AMOUNT");
    const data = await this.req<{
      id: string;
      address: string;
      amount?: number;
      fiatAmount?: number;
      accountName?: string;
      status?: string;
    }>("POST", "/offramp", {
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      currency: "NGN",
      fiatAmount,
      mint: this.usdcMint,
      chain: "SOLANA",
      webhookURL: this.webhookUrl,
      referenceId: input.referenceId,
      narration: `Rempa payment ${input.referenceId}`.slice(0, 100),
    });
    if (!data?.id || !data.address) throw new Error("PAJ_ORDER_INCOMPLETE");
    return {
      orderId: data.id,
      depositAddress: data.address,
      ...(data.accountName ? { accountName: data.accountName } : {}),
      ...(typeof data.amount === "number" && data.amount > 0 ? { tokenAmount: data.amount } : {}),
      status: data.status ? mapPajStatus(data.status) : "INIT",
    };
  }

  async getOrderStatus(orderId: string): Promise<PayoutStatus> {
    const data = await this.req<{ status: string }>("GET", `/transaction/${encodeURIComponent(orderId)}`);
    return mapPajStatus(data.status);
  }

  /**
   * Headers: X-PAJ-Timestamp (unix seconds) + X-PAJ-Signature: v1=<hex HMAC-SHA256>.
   * Signed over `{timestamp}.{rawBody}` with the key's webhookSecret (docs.paj.cash/concepts/webhook-signatures).
   */
  parseWebhook(rawBody: string, signature: string | null, timestamp?: string | null): WebhookEvent {
    if (!signature || !timestamp) throw new Error("PAJ_WEBHOOK_NO_SIGNATURE");

    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
      throw new Error("PAJ_WEBHOOK_TIMESTAMP_EXPIRED");
    }

    const received = signature.trim().replace(/^v1=/, "");
    const expected = createHmac("sha256", this.webhookSecret).update(`${timestamp}.${rawBody}`).digest("hex");
    if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) {
      throw new Error("PAJ_WEBHOOK_INVALID_SIGNATURE");
    }

    const payload = JSON.parse(rawBody) as { id?: string; orderId?: string; status: string; referenceId?: string };
    const orderId = payload.id ?? payload.orderId;
    if (!orderId) throw new Error("PAJ_WEBHOOK_NO_ORDER_ID");
    return { orderId, status: mapPajStatus(payload.status), referenceId: payload.referenceId };
  }
}

export function mapPajStatus(raw: string): PayoutStatus {
  switch (raw?.toUpperCase()) {
    case "INIT":        return "INIT";
    case "PAID":
    case "PROCESSING":  return "PROCESSING";
    case "COMPLETED":
    case "SUCCESS":     return "COMPLETED";
    case "ERROR":
    case "FAILED":
    case "REVERSED":    return "ERROR";
    default:            return "INIT";
  }
}
