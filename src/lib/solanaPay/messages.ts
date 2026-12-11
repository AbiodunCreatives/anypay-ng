/**
 * Solana Pay transaction-request helpers: the CORS headers wallets need, and the short messages a wallet shows
 * when we refuse to build a transaction. Pure module.
 */

/** Wallets call the endpoint from their own origin (or natively), so it is open cross-origin. No cookies are used. */
export const SOLANA_PAY_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Accept-Encoding",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

const PICK_ANOTHER = "Pick another token on the checkout page, then scan again.";

const WALLET_MESSAGES: Record<string, { status: number; message: string }> = {
  INVALID_PAYMENT_ID: { status: 400, message: "This payment link isn't valid. Ask the merchant for a new one." },
  INVALID_ACCOUNT: { status: 400, message: "Your wallet sent an invalid account. Nothing was charged." },
  INVALID_WALLET_ADDRESS: { status: 400, message: "Your wallet sent an invalid account. Nothing was charged." },
  INVALID_MINT: { status: 400, message: `This token isn't supported. ${PICK_ANOTHER}` },
  INVALID_JSON: { status: 400, message: "Your wallet sent a request we couldn't read. Nothing was charged." },
  PAYMENT_NOT_FOUND: { status: 404, message: "We couldn't find this payment. Ask the merchant for a new link." },
  PAYMENT_EXPIRED: { status: 410, message: "This payment link has expired. Ask the merchant for a new one. Nothing was charged." },
  ALREADY_PAID: { status: 409, message: "This order is already paid. Don't pay again." },
  ATTEMPT_IN_FLIGHT: { status: 409, message: "A payment for this order is already confirming. Don't pay again." },
  TOKEN_NOT_IN_WALLET: { status: 422, message: `This wallet doesn't hold the token you picked. ${PICK_ANOTHER}` },
  NOT_ENOUGH_BALANCE: { status: 422, message: `This wallet doesn't have enough of that token for this payment. ${PICK_ANOTHER}` },
  NEED_SOL_FOR_FEES: { status: 422, message: "You need about 0.01 SOL in this wallet for network fees. Add a little SOL, then scan again." },
  TOKEN_STOP: { status: 422, message: `This token doesn't have enough trading liquidity to pay safely. ${PICK_ANOTHER}` },
  NO_PRICE: { status: 422, message: `We can't find a live price for this token. ${PICK_ANOTHER}` },
  NO_ROUTE: { status: 422, message: `No exchange can swap this token to USDC right now. ${PICK_ANOTHER}` },
  PRICE_MOVING: { status: 422, message: "This token's price is moving fast. Scan again for a fresh quote." },
  RATE_LIMITED: { status: 429, message: "Too many requests. Wait a few seconds and scan again." },
  RATE_STALE: { status: 503, message: "The exchange rate is out of date right now. Try again in a minute." },
  SIMULATION_FAILED: { status: 502, message: "We couldn't prepare this payment just now. Nothing was charged. Scan again or pick another token." },
  SIMULATION_DELTA_SHORT: { status: 502, message: "We couldn't prepare this payment just now. Nothing was charged. Scan again or pick another token." },
  UNSAFE_TX: { status: 502, message: "We stopped this payment because it didn't pass our safety checks. Nothing was charged." },
  MERCHANT_NOT_READY: { status: 409, message: "This shop hasn't finished setting up payouts yet. Nothing was charged." },
  PAYOUT_UNAVAILABLE: { status: 503, message: "We couldn't set up the shop's naira payout just now. Nothing was charged. Scan again in a minute." },
  PAYOUT_ORDER_PENDING: { status: 409, message: "Getting this payment ready. Scan again in a few seconds." },
};

const FALLBACK = { status: 500, message: "We couldn't prepare this payment. Nothing was charged. Please try again." };

export function walletError(code: string): { status: number; message: string } {
  return WALLET_MESSAGES[code] ?? FALLBACK;
}

/** solana:<link> for a transaction request. The link has query params, so it is URL-encoded (spec: Link). */
export function solanaPayUrl(origin: string, paymentId: string, mint: string): string {
  const link = `${origin.replace(/\/$/, "")}/api/solana-pay/${paymentId}?token=${mint}`;
  return `solana:${encodeURIComponent(link)}`;
}
