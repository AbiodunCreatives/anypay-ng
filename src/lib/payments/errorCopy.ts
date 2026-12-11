/**
 * Plain-language copy for API error codes and failed-status codes shown in the UI.
 * Source: .kiro/skills/pay-any-token-checkout/references/ux-copy.md (Status panel).
 * Pure module, safe to import on the client. Never show a raw code to the shopper.
 */
const ERROR_COPY: Record<string, string> = {
  // merchant side
  BANK_REQUIRED: "Add your bank account first, so we know where to send your naira.",
  NO_ACCOUNT: "No account with that email. Create one instead.",
  EMAIL_ONLY: "Sign-in codes go by email for now. Enter your email address.",
  EMAIL_NOT_CONFIGURED: "We can't send sign-in codes right now. Please try again later.",
  EMAIL_SEND_FAILED: "We couldn't send your code just now. Try again in a minute.",
  NOT_FOUND: "We couldn't find this shop. Check the link and try again.",
  UNAUTHORIZED: "Please sign in again.",
  CODE_WRONG: "That code isn't right. Check it and try again.",
  CODE_EXPIRED: "That code has expired. Go back and ask for a new one.",
  INVALID_CONTACT: "Enter a valid email address, like you@shop.com.",
  INVALID_BUSINESS_NAME: "Enter your business name (2 to 60 characters).",
  ACCOUNT_NOT_FOUND: "We couldn't find that account. Check the bank and the 10 digits.",
  ACCOUNT_UNAVAILABLE: "We couldn't check that account right now. Try again in a moment.",
  ACCOUNT_INVALID: "That bank or account number doesn't look right.",
  // status-panel failures
  TX_FAILED: "Your payment didn't go through. Only a small network fee was used. You can try again.",
  BLOCKHASH_EXPIRED: "Your payment didn't go through, and nothing was taken. You can try again.",
  NOT_LANDED: "Your payment didn't go through, and nothing was taken. You can try again.",
  VERIFY_MISMATCH: "We couldn't confirm the merchant got the full amount. Please don't pay again.",
  QUOTE_EXPIRED: "This quote ran out. Scan again for a fresh one.",
  PAYMENT_EXPIRED: "This payment link has expired. Ask the merchant for a new one.",
  UNSAFE_TX: "We stopped this payment because it didn't pass our safety checks. Nothing was sent.",
  RATE_LIMITED: "Prices are busy right now. Try again in a few seconds.",
  CG_UNAVAILABLE: "Prices are busy right now. Try again in a few seconds.",
  INTERNAL: "Prices are busy right now. Try again in a few seconds.",
  SIMULATION_FAILED: "We couldn't prepare this payment just now. Try again, or pick another token.",
  SIMULATION_FAILED_POST_SIGN: "Your payment didn't go through, and nothing was taken. You can try again.",
  ATTEMPT_IN_FLIGHT: "A payment is already being confirmed. Please wait.",
  MEMO_MISMATCH: "We couldn't match this payment to the order. Please don't pay again; contact the merchant.",
  REFERENCE_MISSING: "We couldn't match this payment to the order. Please don't pay again; contact the merchant.",
  MERCHANT_ATA_MISSING: "We couldn't confirm the merchant got the full amount. Please don't pay again.",
  ALREADY_PAID: "This payment is already complete.",
  // attempt-level token problems
  NOT_ENOUGH_BALANCE: "You don't have enough of this token to cover the payment. Pick another token.",
  NEED_SOL_FOR_FEES: "You need about 0.01 SOL for network fees. Add a little SOL and try again.",
  NO_ROUTE: "No exchange can swap this token to USDC right now. Try SOL or USDC instead.",
  NO_PRICE: "We can't find a live price for this token. Try SOL or USDC instead.",
  TOKEN_STOP: "This token can't pay right now. Try SOL or USDC instead.",
  TOKEN_NOT_IN_WALLET: "Your wallet doesn't hold this token. Pick another one and scan again.",
  INVALID_MINT: "That doesn't look like a Solana token address. Check it and try again.",
  PRICE_MOVING: "This token's price is moving fast. Tap to get a fresh quote.",
  // merchant form
  INVALID_INPUT: "Enter a valid amount.",
  AMOUNT_INVALID: "Enter a valid amount.",
  AMOUNT_TOO_LARGE: "That amount is above the per-payment limit. Try a smaller amount.",
  AMOUNT_TOO_SMALL: "That amount is too small. Try a larger amount.",
  CURRENCY_NOT_ALLOWED: "That currency isn't supported yet.",
  CURRENCY_NOT_SUPPORTED: "That currency isn't supported yet.",
  IDEMPOTENCY_KEY_REUSED: "That request was already used with a different amount. Try again.",
  RATE_STALE: "The exchange rate is out of date right now. Try again in a minute.",
  MERCHANT_NOT_READY: "This shop hasn't finished setting up its bank account yet.",
  PAYOUT_UNAVAILABLE: "We couldn't set up the shop's naira payout just now. Nothing was charged. Try again in a minute.",
  PAYOUT_ORDER_PENDING: "Getting this payment ready. Scan again in a few seconds.",
};

export const GENERIC_ERROR = "Something went wrong. Nothing was sent. Please try again.";

export function errorCopy(code: string | null | undefined): string {
  if (!code) return GENERIC_ERROR;
  if (ERROR_COPY[code]) return ERROR_COPY[code];
  if (code.startsWith("AMOUNT")) return ERROR_COPY.AMOUNT_INVALID;
  return GENERIC_ERROR;
}
