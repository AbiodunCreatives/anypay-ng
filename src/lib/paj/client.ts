import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const BASE = "https://api.paj.cash/pub/v2";

function apiKey(): string {
  const k = process.env.PAJ_API_KEY;
  if (!k) throw new Error("PAJ_API_KEY not set");
  return k;
}

function headers(): HeadersInit {
  return { "x-api-key": apiKey(), "Content-Type": "application/json" };
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: headers(),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw Object.assign(new Error(`PAJ_HTTP_${res.status}`), { status: res.status, body: text });
  }
  return res.json() as Promise<T>;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export type PajBank = { code: string; name: string };

export type PajBankAccountResult = {
  id: string;
  accountName: string;
  accountNumber: string;
  bank: string;
  /** Solana deposit address for this bank account */
  address: string;
};

export type PajToken = {
  chain: string;
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  logo: string | null;
};

export type PajRates = {
  onRampRate: { rate: number };
  offRampRate: { rate: number };
};

export type PajOfframpOrder = {
  id: string;
  /** Deposit address: send tokens here */
  address: string;
  /** Exact token amount the buyer must send */
  amount: number;
  /** Naira amount that will be paid out */
  fiatAmount: number;
  accountName: string;
  status: string;
};

// ── API calls ─────────────────────────────────────────────────────────────────

/** GET /pub/v2/bank — list of Nigerian banks */
export async function getBanks(): Promise<PajBank[]> {
  const res = await req<PajBank[]>("GET", "/bank");
  return res;
}

/**
 * POST /pub/v2/bank-account — register a bank account and get its permanent Solana deposit address.
 * Idempotent: registering the same account returns the same record.
 */
export async function registerBankAccount(input: {
  bankCode: string;
  accountNumber: string;
}): Promise<PajBankAccountResult> {
  return req("POST", "/bank-account", { bankCode: input.bankCode, accountNumber: input.accountNumber });
}

/** GET /pub/v2/bank-account?accountNumber=... — look up a bank account */
export async function getBankAccount(input: {
  address?: string;
  accountNumber?: string;
}): Promise<PajBankAccountResult | null> {
  const qs = input.address
    ? `?address=${encodeURIComponent(input.address)}`
    : `?accountNumber=${encodeURIComponent(input.accountNumber!)}`;
  try {
    return await req("GET", `/bank-account${qs}`);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** GET /pub/v2/rate?currency=NGN — live offramp rate (NGN per 1 USD) */
export async function getRates(currency = "NGN"): Promise<PajRates> {
  return req("GET", `/rate?currency=${currency}`);
}

/** GET /pub/v2/tokens?chain=SOLANA — all tokens PAJ has seen on Solana */
export async function getTokens(chain = "SOLANA"): Promise<PajToken[]> {
  return req("GET", `/tokens?chain=${chain}`);
}

/** GET /pub/v2/tokens/:address?chain=SOLANA — single token lookup (fetches from chain if unknown) */
export async function getToken(address: string, chain = "SOLANA"): Promise<PajToken | null> {
  try {
    return await req("GET", `/tokens/${encodeURIComponent(address)}?chain=${chain}`);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/**
 * POST /pub/v2/offramp — create an offramp order for an exact naira amount.
 * PAJ returns the exact token amount the buyer must send and the deposit address.
 *
 * The address is lent from a pool: a new order on the same address cancels the previous one.
 * We always create a fresh order when the buyer picks a token.
 */
export async function createOfframpOrder(input: {
  bankCode: string;
  accountNumber: string;
  fiatAmount: number;      // naira amount
  mint: string;            // Solana token mint address
  webhookUrl: string;
  referenceId: string;
  narration?: string;
}): Promise<PajOfframpOrder> {
  return req("POST", "/offramp", {
    bankCode: input.bankCode,
    accountNumber: input.accountNumber,
    currency: "NGN",
    fiatAmount: input.fiatAmount,
    mint: input.mint,
    chain: "SOLANA",
    webhookURL: input.webhookUrl,
    referenceId: input.referenceId,
    ...(input.narration ? { narration: input.narration } : {}),
  });
}

/** GET /pub/v2/offramp/:id — get order status */
export async function getOfframpOrder(orderId: string): Promise<PajOfframpOrder | null> {
  try {
    return await req("GET", `/offramp/${encodeURIComponent(orderId)}`);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

// ── Webhook verification ───────────────────────────────────────────────────────

/**
 * Verify a PAJ webhook delivery.
 * Header X-PAJ-Timestamp + X-PAJ-Signature (v1=<hex HMAC-SHA256>).
 * Signed over: `{timestamp}.{rawBody}`
 * Rejects timestamps older than 5 minutes.
 */
export function verifyWebhook(rawBody: string, headers: {
  "x-paj-timestamp"?: string | null;
  "x-paj-signature"?: string | null;
}): boolean {
  const secret = process.env.PAJ_WEBHOOK_SECRET;
  if (!secret) throw new Error("PAJ_WEBHOOK_SECRET not set");

  const timestamp = headers["x-paj-timestamp"];
  const received = (headers["x-paj-signature"] ?? "").replace(/^v1=/, "");

  if (!timestamp || !received) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");

  if (received.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(received, "hex"), Buffer.from(expected, "hex"));
}

export type PajWebhookPayload = {
  id: string;        // PAJ order id
  status: string;    // INIT | PROCESSING | COMPLETED | ERROR
  referenceId?: string;
  [key: string]: unknown;
};
