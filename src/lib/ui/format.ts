const WAT = "Africa/Lagos";

export function formatNaira(amount: string | number, frac = 0): string {
  const n = typeof amount === "number" ? amount : parseFloat(amount);
  const hasKobo = Math.abs(n % 1) > 0;
  return `₦${new Intl.NumberFormat("en-NG", { minimumFractionDigits: hasKobo ? 2 : frac, maximumFractionDigits: hasKobo ? 2 : frac }).format(n)}`;
}

const day = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: WAT });
const time = (ms: number) => new Date(ms).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: WAT }).replace(/\s?(am|pm)/i, (_, x: string) => ` ${x.toUpperCase()}`);

/** "Today, 2:14 PM" / "Yesterday, 9:02 AM" / "3 Dec, 4:30 PM" in WAT. */
export function formatWhen(ms: number, now: number): string {
  if (day(ms) === day(now)) return `Today, ${time(ms)}`;
  if (day(ms) === day(now - 86_400_000)) return `Yesterday, ${time(ms)}`;
  const d = new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: WAT });
  return `${d}, ${time(ms)}`;
}

/** "5 Dec 2026, 9:24 PM WAT" (12-hour, same style as formatWhen). */
export function formatFull(ms: number): string {
  const d = new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: WAT });
  return `${d}, ${time(ms)} WAT`;
}

/** Payment id as readable groups: "DEMO PAID PAYM". */
export function formatReference(id: string): string {
  return (id.slice(0, 12).toUpperCase().match(/.{1,4}/g) ?? []).join(" ");
}
