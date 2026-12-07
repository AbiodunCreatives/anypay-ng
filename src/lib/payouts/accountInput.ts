/** Pure state for the account-number field + verification result. Safe on the client. */
export const ACCOUNT_LENGTH = 10;

export type AccountFieldState =
  | { kind: "empty" }
  | { kind: "typing"; digits: string; remaining: number }
  | { kind: "ready"; digits: string } // 10 digits but no bank chosen yet
  | { kind: "resolving"; digits: string }
  | { kind: "verified"; digits: string; accountName: string }
  | { kind: "not_found"; digits: string }
  | { kind: "unavailable"; digits: string };

export function cleanAccountNumber(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, ACCOUNT_LENGTH);
}

export function accountFieldState(
  raw: string,
  bankChosen: boolean,
  result?: { digits: string; status: "verified" | "not_found" | "unavailable"; accountName?: string },
): AccountFieldState {
  const digits = cleanAccountNumber(raw);
  if (!digits) return { kind: "empty" };
  if (digits.length < ACCOUNT_LENGTH || !bankChosen) {
    return digits.length < ACCOUNT_LENGTH ? { kind: "typing", digits, remaining: ACCOUNT_LENGTH - digits.length } : { kind: "ready", digits };
  }
  if (result && result.digits === digits) {
    if (result.status === "verified") return { kind: "verified", digits, accountName: result.accountName ?? "" };
    return { kind: result.status, digits } as AccountFieldState;
  }
  // 10 digits + a bank and no answer for them yet: the lookup is (about to be) in flight.
  return { kind: "resolving", digits };
}

export function maskAccount(accountNumber: string): string {
  return `••${accountNumber.slice(-4)}`;
}
