import "server-only";
import { isAddress } from "@solana/kit";
import Decimal from "decimal.js";
import { getStore } from "@/lib/payments/store";
import { getPayouts } from "./index";
import type { Payment } from "@/lib/payments/types";
import type { Merchant } from "@/lib/merchants/types";

/** PAJ re-lends an order address after ~2h with no deposit; never build a transfer to an order older than this. */
export const PAJ_ORDER_MAX_AGE_MS = 90 * 60_000;
/** How far PAJ's USDC quote may sit from our CoinGecko target before we ignore it (guards against unit mix-ups). */
const PAJ_QUOTE_BAND = 0.15;
/** Page views and polls read the PAJ status at most this often per payment. */
const STATUS_REFRESH_MS = 15_000;

/**
 * Opens the PAJ offramp order for a payment exactly once and points the payment at the order's address.
 *
 * Called on the first wallet scan, with the payment lock held, before any transaction is built: the buyer's USDC
 * can only ever go to the address of the single order stored here, so the merchant is paid out once per payment.
 * PAJ does not deduplicate referenceId, so a store claim (set-if-absent) also stops two servers opening two orders.
 */
export async function ensurePayoutOrder(paymentId: string): Promise<Payment> {
  const store = await getStore();
  const payment = await store.getPayment(paymentId);
  if (!payment) throw Object.assign(new Error("PAYMENT_NOT_FOUND"), { id: paymentId });

  if (payment.payout?.orderId) {
    if (Date.now() - payment.payout.createdAt > PAJ_ORDER_MAX_AGE_MS) throw new Error("PAYMENT_EXPIRED");
    return payment;
  }
  if (!payment.merchantId) throw new Error("MERCHANT_NOT_READY");
  const merchant = await store.getKV<Merchant>(`merchant:${payment.merchantId}`);
  if (!merchant?.bankCode || !merchant.accountNumber) throw new Error("MERCHANT_NOT_READY");

  const claimed = await store.setKVIfAbsent(`payout-claim:${payment.id}`, { at: Date.now() }, 24 * 3600);
  if (!claimed) {
    // Another request claimed it. If it finished, use its order; otherwise ask the wallet to retry.
    const fresh = await store.getPayment(paymentId);
    if (fresh?.payout?.orderId) return fresh;
    throw new Error("PAYOUT_ORDER_PENDING");
  }

  const payouts = getPayouts();
  let order;
  try {
    order = await payouts.createOfframpOrder({
      referenceId: payment.id,
      bankCode: merchant.bankCode,
      accountNumber: merchant.accountNumber,
      fiatAmount: payment.fiatAmount,
    });
  } catch (e) {
    // Nothing was opened (or PAJ refused it): release the claim so a later scan can try again.
    await store.delKV(`payout-claim:${payment.id}`);
    console.error("[payout] PAJ offramp order failed", payment.id, e instanceof Error ? e.message : e);
    throw new Error("PAYOUT_UNAVAILABLE");
  }
  if (!isAddress(order.depositAddress)) {
    console.error("[payout] PAJ returned a non-Solana deposit address", payment.id, order.orderId);
    throw new Error("PAYOUT_UNAVAILABLE");
  }

  const now = Date.now();
  const quoted = order.tokenAmount ? pajQuoteAtomic(order.tokenAmount, BigInt(payment.usdcTargetAtomic)) : null;
  const updated: Payment = {
    ...payment,
    merchantWallet: order.depositAddress,
    ...(quoted ? {
      usdcTargetAtomic: quoted.toString(),
      rate: {
        fiatPerUsdc: new Decimal(payment.fiatAmount).div(new Decimal(quoted.toString()).div(1e6)).toFixed(6),
        source: "paj:/offramp" as const,
        lastUpdatedAt: Math.floor(now / 1000),
        fetchedAt: Math.floor(now / 1000),
      },
    } : {}),
    payout: {
      mode: "paj",
      orderId: order.orderId,
      depositAddress: order.depositAddress,
      ...(quoted ? { quotedUsdcAtomic: quoted.toString() } : {}),
      status: order.status,
      bankName: merchant.bankName ?? "Bank",
      accountLast4: merchant.accountNumber.slice(-4),
      accountName: order.accountName ?? merchant.accountName ?? "",
      createdAt: now,
      updatedAt: now,
    },
  };
  await store.setPayment(updated);
  return updated;
}

/** PAJ's USDC amount for the naira price, in atomic units, if it is within the sanity band of our own target. */
export function pajQuoteAtomic(tokenAmount: number, ourTargetAtomic: bigint): bigint | null {
  const atomic = BigInt(new Decimal(tokenAmount).mul(1e6).ceil().toFixed(0));
  if (atomic <= 0n || ourTargetAtomic <= 0n) return null;
  const ratio = new Decimal(atomic.toString()).div(ourTargetAtomic.toString()).toNumber();
  if (Math.abs(ratio - 1) > PAJ_QUOTE_BAND) {
    console.warn("[payout] PAJ quote outside sanity band, keeping CoinGecko target", { atomic: atomic.toString(), ours: ourTargetAtomic.toString() });
    return null;
  }
  return atomic;
}

/**
 * Read-only: refreshes the stored PAJ order status for a confirmed payment (webhooks are the primary path).
 * Never opens an order, so page views and polling cannot create payouts. Errors are logged, not thrown.
 */
export async function refreshPayout(payment: Payment): Promise<Payment> {
  if (payment.status !== "confirmed" || !payment.payout) return payment;
  const rec = payment.payout;
  if (rec.status === "COMPLETED" || rec.status === "ERROR") return payment;
  if (Date.now() - rec.updatedAt < STATUS_REFRESH_MS) return payment;

  const store = await getStore();
  try {
    const next = await getPayouts().getOrderStatus(rec.orderId);
    const now = Date.now();
    const lock = await store.acquireLock(payment.id);
    try {
      const fresh = (await store.getPayment(payment.id)) ?? payment;
      if (!fresh.payout || fresh.payout.orderId !== rec.orderId) return fresh;
      const updated: Payment = { ...fresh, payout: { ...fresh.payout, status: next, updatedAt: now } };
      await store.setPayment(updated);
      return updated;
    } finally {
      await lock();
    }
  } catch (e) {
    console.error("[payout] PAJ status refresh failed", payment.id, rec.orderId, e instanceof Error ? e.message : e);
    return payment;
  }
}
