import type { Bank } from "./types";

/** The bank list comes from PAJ (GET /bank). */

/** Case-insensitive "contains" search, names starting with the query first. */
export function searchBanks(banks: Bank[], query: string): Bank[] {
  const q = query.trim().toLowerCase();
  if (!q) return banks;
  const hit = banks.filter((b) => b.name.toLowerCase().includes(q));
  return [...hit.filter((b) => b.name.toLowerCase().startsWith(q)), ...hit.filter((b) => !b.name.toLowerCase().startsWith(q))];
}
