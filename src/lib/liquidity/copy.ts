/**
 * Maps liquidity stop/caution codes to plain-language UX copy.
 * Template tokens: {fiat} = formatted merchant price, {token} = symbol,
 * {needed} = required amount, {have} = current balance.
 */
export type StopCopyCode =
  | "NO_PRICE"
  | "THIN_LIQUIDITY"
  | "THIN_FOR_AMOUNT"
  | "STALE_TRADES"
  | "BONDING_CURVE"
  | "HONEYPOT"
  | "HIGH_PRICE_IMPACT"
  | "RATE_MISMATCH"
  | "NO_ROUTE"
  | "NOT_ENOUGH_BALANCE"
  | "NEED_SOL_FOR_FEES"
  | "PRICE_MOVING";

export type CautionCopyCode = "LOW_SCORE" | "UNVERIFIED" | "FREEZE_AUTH";

export type CopyCode = StopCopyCode | CautionCopyCode;

export type VerdictBadge = "Can pay" | "Careful" | "Can't pay" | "Not enough" | "Add SOL" | "Try again";

export type CopyEntry = {
  badge: VerdictBadge;
  line: string; // may contain {fiat}, {token}, {needed}, {have}
};

const STOP_COPY: Record<StopCopyCode, CopyEntry> = {
  NO_PRICE: {
    badge: "Can't pay",
    line: "We can't find a live price for {token}, so we can't pay with it safely. Try SOL or USDC instead.",
  },
  THIN_LIQUIDITY: {
    badge: "Can't pay",
    line: "There isn't enough money in {token}'s trading pools to swap it safely. Try SOL or USDC instead.",
  },
  THIN_FOR_AMOUNT: {
    badge: "Can't pay",
    line: "{token}'s trading pools are too small for a {fiat} payment. Try a smaller amount or another token.",
  },
  STALE_TRADES: {
    badge: "Can't pay",
    line: "Nobody has traded {token} in the last hour, so its price can't be trusted right now.",
  },
  BONDING_CURVE: {
    badge: "Can't pay",
    line: "{token} is still on its launch curve and can't be swapped reliably yet.",
  },
  HONEYPOT: {
    badge: "Can't pay",
    line: "{token} looks like it can't be sold, so we won't use it.",
  },
  HIGH_PRICE_IMPACT: {
    badge: "Can't pay",
    line: "Paying with {token} would move its price by more than 1%, so you'd lose too much. Try SOL or USDC.",
  },
  RATE_MISMATCH: {
    badge: "Can't pay",
    line: "The swap price for {token} is more than 3% worse than the market price, so we stopped it to protect you.",
  },
  NO_ROUTE: {
    badge: "Can't pay",
    line: "No exchange can swap {token} to USDC right now. Try SOL or USDC instead.",
  },
  NOT_ENOUGH_BALANCE: {
    badge: "Not enough",
    line: "You'd need about {needed} {token}, and you have {have}.",
  },
  NEED_SOL_FOR_FEES: {
    badge: "Add SOL",
    line: "You need about 0.01 SOL for network fees. Add a little SOL and try again.",
  },
  PRICE_MOVING: {
    badge: "Try again",
    line: "{token}'s price is moving fast. Tap to get a fresh quote.",
  },
};

const CAUTION_COPY: Record<CautionCopyCode, CopyEntry> = {
  LOW_SCORE: {
    badge: "Careful",
    line: "This is a new or little-known token. It can pay, but double-check you're happy to spend it.",
  },
  UNVERIFIED: {
    badge: "Careful",
    line: "This token isn't verified yet. It can still pay because its trading pools are deep enough.",
  },
  FREEZE_AUTH: {
    badge: "Careful",
    line: "This token's creator can freeze accounts. Your payment is unaffected, but keep that in mind.",
  },
};

/** Returns the badge and copy line for a given stop/caution code. */
export function getCopy(code: CopyCode): CopyEntry {
  if (code in STOP_COPY) return STOP_COPY[code as StopCopyCode];
  return CAUTION_COPY[code as CautionCopyCode];
}

/**
 * Interpolates template tokens in a copy line.
 *
 * Example:
 *   interpolate("You'd need {needed} {token}, and you have {have}.", { token: "WOJAK", needed: "5", have: "3" })
 *   → "You'd need 5 WOJAK, and you have 3."
 */
export function interpolate(
  line: string,
  vars: Partial<Record<"fiat" | "token" | "needed" | "have", string>>,
): string {
  return line.replace(/\{(fiat|token|needed|have)\}/g, (_, key) => vars[key as keyof typeof vars] ?? `{${key}}`);
}

/**
 * Returns the first stop code from the stops array for display purposes,
 * or the first caution code, or null if the token is fully go.
 */
export function primaryCode(stops: string[], cautions: string[]): CopyCode | null {
  if (stops.length > 0) return stops[0] as StopCopyCode;
  if (cautions.length > 0) return cautions[0] as CautionCopyCode;
  return null;
}

/** Convenience: get the full copy entry for the first stop/caution in a verdict. */
export function stopReason(
  stops: string[],
  cautions: string[],
  vars: Partial<Record<"fiat" | "token" | "needed" | "have", string>> = {},
): { badge: VerdictBadge; line: string } | null {
  const code = primaryCode(stops, cautions);
  if (!code) return null;
  const entry = getCopy(code);
  return { badge: entry.badge, line: interpolate(entry.line, vars) };
}

export type VerdictTone = "go" | "caution" | "stop";

/**
 * Everything the token list needs for one row: badge text, colour tone and the plain-language line.
 * Never returns a raw code. If a template variable is missing, the line falls back to a generic sentence.
 */
export function verdictDisplay(opts: {
  verdict: VerdictTone;
  stops: string[];
  cautions: string[];
  symbol: string;
  fiat: string;
  needed?: string;
  have?: string;
}): { badge: VerdictBadge; tone: VerdictTone; line: string | null } {
  const { verdict, stops, cautions, symbol, fiat, needed, have } = opts;
  if (verdict === "go" && stops.length === 0 && cautions.length === 0) {
    return { badge: "Can pay", tone: "go", line: null };
  }
  const known = [...stops, ...cautions].filter((c) => c in STOP_COPY || c in CAUTION_COPY);
  const knownStops = stops.filter((c) => c in STOP_COPY);
  const knownCautions = cautions.filter((c) => c in CAUTION_COPY);
  const reason = stopReason(knownStops, knownCautions, { fiat, token: symbol, needed, have });
  const tone: VerdictTone = verdict === "stop" || knownStops.length > 0 ? "stop" : "caution";
  if (!reason || known.length === 0) {
    return tone === "stop"
      ? { badge: "Can't pay", tone, line: `${symbol} can't be used for this payment. Try SOL or USDC instead.` }
      : { badge: "Careful", tone, line: null };
  }
  const line = /\{(fiat|token|needed|have)\}/.test(reason.line)
    ? `You don't have enough ${symbol} to cover ${fiat}.`
    : reason.line;
  return { badge: reason.badge, tone, line };
}
