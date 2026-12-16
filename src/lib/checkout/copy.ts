/** Buyer-facing wording for who pays what. Pure, safe on the client. */
export function describePayment(o: { settlesToBank?: boolean; fiat: string; usdc: string }) {
  const youPay = `You pay about ${o.usdc} USDC`;
  const shopGets = o.settlesToBank
    ? `The shop receives ${o.fiat} in its bank`
    : `The shop receives ${o.usdc} USDC`;
  const shopRow = o.settlesToBank ? o.fiat : `${o.usdc} USDC`;
  return { youPay, shopGets, shopRow };
}

/** Label for the last timeline step, or null when the merchant is not paid out to a bank. */
export function payoutStepLabel(o: { settlesToBank?: boolean }): string | null {
  if (!o.settlesToBank) return null;
  return "Naira sent to the merchant's bank";
}
