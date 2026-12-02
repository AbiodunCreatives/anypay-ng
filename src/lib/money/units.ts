import Decimal from "decimal.js";

/**
 * Converts a bigint base-unit amount to a human-readable decimal string.
 * Never uses JS number to avoid precision loss.
 *
 * @param amount - base unit amount as bigint
 * @param decimals - number of decimal places for this token
 * @param maxFrac - max fractional digits to show (default 6)
 */
export function formatUnits(amount: bigint, decimals: number, maxFrac = 6): string {
  const d = new Decimal(amount.toString()).div(new Decimal(10).pow(decimals));
  // Use toDecimalPlaces then strip trailing zeros
  return d.toDecimalPlaces(maxFrac, Decimal.ROUND_DOWN).toFixed().replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/**
 * Converts a decimal string to a bigint base-unit amount, rounding up.
 */
export function parseUnits(amount: string, decimals: number): bigint {
  const d = new Decimal(amount).mul(new Decimal(10).pow(decimals)).toDecimalPlaces(0, Decimal.ROUND_UP);
  return BigInt(d.toFixed(0));
}

/**
 * Integer ceiling division for bigints.
 */
export function ceilDiv(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new Error("Division by zero");
  return (a + b - 1n) / b;
}

/**
 * Scales a Decimal price to a bigint with `scale` decimal places (for integer arithmetic).
 * e.g. toScaledBigint(new Decimal("1.234567"), 6) => 1234567n
 */
export function toScaledBigint(d: Decimal, scale: number): bigint {
  return BigInt(d.mul(new Decimal(10).pow(scale)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
}
