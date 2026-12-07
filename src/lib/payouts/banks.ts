import type { Bank } from "./types";

/** Demo bank list (CBN codes). The real list comes from PAJ's bank endpoint. */
export const DEMO_BANKS: Bank[] = [
  { code: "044", name: "Access Bank" },
  { code: "063", name: "Access Bank (Diamond)" },
  { code: "050", name: "Ecobank Nigeria" },
  { code: "070", name: "Fidelity Bank" },
  { code: "011", name: "First Bank of Nigeria" },
  { code: "214", name: "First City Monument Bank" },
  { code: "058", name: "Guaranty Trust Bank" },
  { code: "082", name: "Keystone Bank" },
  { code: "50211", name: "Kuda Microfinance Bank" },
  { code: "50515", name: "Moniepoint MFB" },
  { code: "100004", name: "OPay" },
  { code: "999991", name: "PalmPay" },
  { code: "076", name: "Polaris Bank" },
  { code: "221", name: "Stanbic IBTC Bank" },
  { code: "232", name: "Sterling Bank" },
  { code: "032", name: "Union Bank of Nigeria" },
  { code: "033", name: "United Bank for Africa" },
  { code: "035", name: "Wema Bank" },
  { code: "057", name: "Zenith Bank" },
];

/** Case-insensitive "contains" search, names starting with the query first. */
export function searchBanks(banks: Bank[], query: string): Bank[] {
  const q = query.trim().toLowerCase();
  if (!q) return banks;
  const hit = banks.filter((b) => b.name.toLowerCase().includes(q));
  return [...hit.filter((b) => b.name.toLowerCase().startsWith(q)), ...hit.filter((b) => !b.name.toLowerCase().startsWith(q))];
}
