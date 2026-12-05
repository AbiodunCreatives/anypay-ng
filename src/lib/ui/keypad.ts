/** Pure logic for the naira keypad. The caller owns the string; every press returns the next string. */
export type Key = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "back";

export const KEY_ROWS: Key[][] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [".", "0", "back"],
];

const MAX_INT_DIGITS = 9;

export function applyKey(value: string, key: Key): string {
  if (key === "back") return value.slice(0, -1);
  if (key === ".") {
    if (value.includes(".")) return value;
    return value === "" ? "0." : value + ".";
  }
  const dot = value.indexOf(".");
  if (dot >= 0) return value.length - dot - 1 >= 2 ? value : value + key;
  if (value === "0") return key === "0" ? value : key; // no leading zeros
  return value.length >= MAX_INT_DIGITS ? value : value + key;
}

/** "15000.5" -> "15,000.5" (keeps what the user typed, so "15000." shows "15,000."). */
export function formatTyped(value: string): string {
  if (value === "") return "0";
  const [int, frac] = value.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** Amount string ready for the API ("15000." -> "15000"), or null when not payable. */
export function toAmount(value: string, max = 300_000): string | null {
  const v = value.endsWith(".") ? value.slice(0, -1) : value;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  if (!(n > 0) || n > max) return null;
  return v;
}

export function overLimit(value: string, max = 300_000): boolean {
  const v = value.endsWith(".") ? value.slice(0, -1) : value;
  return /^\d+(\.\d+)?$/.test(v) && Number(v) > max;
}
