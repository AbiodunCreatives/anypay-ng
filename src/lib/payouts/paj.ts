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
 * PAJ Cash v2 — https://api.paj.cash/pub/v2
 *
 * PAJ's model for merchant payouts:
 *   1. Register the merchant's bank account once → PAJ returns a permanent Solana deposit address
 *   2. USDC sent to that address is automatically converted to naira and paid to the bank
 *   3. No per-payment offramp order needed — the address IS the payment destination
 *
 * createOfframpOrder is kept for explicit fixed-amount orders (e.g. if we want to lock the naira amount).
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
    // GET /pub/v2/bank → array of { id, name, country, code, logo? }
    const data = await this.req<{ id: string; name: string; code: string; logo?: string | null }[]>("GET", "/bank");
    return data.map((b) => ({ code: b.code, name: b.name, logo: b.logo ?? undefined }));
  }

  /**
   * Register a bank account with PAJ. Returns the account name (from the bank) and
   * the permanent Solana deposit address. USDC sent there → naira automatically.
   * Registering the same account again returns the same record.
   */
  async registerBankAccount(input: { bankCode: string; accountNumber: string }): Promise<RegisterResult> {
    try {
      const data = await this.req<{
        id: string;
        accountName: string;
        accountNumber: string;
        bank: string;
        address: string;
      }>("POST", "/bank-account", {
        bankCode: input.bankCode,
        accountNumber: input.accountNumber,
      });
      return { ok: true, accountName: data.accountName, depositAddress: data.address };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("PAJ_HTTP_400")) return { ok: false, code: "NOT_FOUND" };
      if (msg.includes("PAJ_HTTP_404")) return { ok: false, code: "NOT_FOUND" };
      return { ok: false, code: "UNAVAILABLE" };
    }
  }

  /** resolveAccount is now backed by registerBankAccount — same call, same result. */
  async resolveAccount(input: { bankCode: string; accountNumber: string }): Promise<ResolveResult> {
    const r = await this.registerBankAccount(input);
    if (!r.ok) return r;
    return { ok: true, accountName: r.accountName };
  }

  /**
   * Create an explicit offramp order for a fixed naira amount.
   * The returned address is where USDC must be sent.
   */
  async createOfframpOrder(input: OfframpOrderInput): Promise<OfframpOrder> {
    const data = await this.req<{
      id: string;
      address: string;
      amount: number;
      fiatAmount: number;
      rate: number;
      fee: number;
    }>("POST", "/offramp", {
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      currency: "NGN",
      fiatAmount: input.fiatAmount,
      mint: this.usdcMint,
      chain: "SOLANA",
      webhookURL: this.webhookUrl,
      referenceId: input.referenceId,
      narration: `Rempa payment ${input.referenceId}`,
    });

    return {
      orderId: data.id,
      depositAddress: data.address,
      accountName: input.accountNumber, // PAJ doesn't return accountName on offramp, we stored it at registration
      status: "INIT",
    };
  }

  async getOrderStatus(
    order: { orderId: string; status: PayoutStatus; createdAt: number },
    _now: number,
  ): Promise<PayoutStatus> {
    try {
      const data = await this.req<{ status: string }>("GET", `/offramp/${order.orderId}`);
      return mapPajStatus(data.status);
    } catch {
      return order.status;
    }
  }

  /**
   * Verify and parse a PAJ webhook.
   * Headers: X-PAJ-Timestamp (unix seconds) + X-PAJ-Signature: v1=<hex>
   * Signed over: `{timestamp}.{rawBody}`
   */
  parseWebhook(rawBody: string, signature: string | null, timestamp?: string | null): WebhookEvent {
    if (!signature || !timestamp) throw new Error("PAJ_WEBHOOK_NO_SIGNATURE");

    const ts = Number(timestamp);
    if (isNaN(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
      throw new Error("PAJ_WEBHOOK_TIMESTAMP_EXPIRED");
    }

    const received = signature.replace(/^v1=/, "");
    const expected = createHmac("sha256", this.webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");

    if (received.length !== expected.length) throw new Error("PAJ_WEBHOOK_INVALID_SIGNATURE");
    if (!timingSafeEqual(Buffer.from(received, "hex"), Buffer.from(expected, "hex"))) {
      throw new Error("PAJ_WEBHOOK_INVALID_SIGNATURE");
    }

    const payload = JSON.parse(rawBody) as { id: string; status: string; referenceId?: string };
    return {
      orderId: payload.id,
      status: mapPajStatus(payload.status),
      referenceId: payload.referenceId,
    };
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
