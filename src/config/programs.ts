import "server-only";

/**
 * Jupiter's aggregator program address.
 * This MUST be read from a live /build response and confirmed before use.
 * If the value changes, verifyJupiterProgram() will throw and the attempt is rejected.
 *
 * Last confirmed: 2026-12-01 from a live mainnet /build response.
 */
export const JUPITER_PROGRAM_ADDRESS = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4" as const;

/**
 * Verifies that the program ID returned by Jupiter /build matches our pinned value.
 * Throws if it doesn't — a changed Jupiter program is a security-critical event.
 */
export function verifyJupiterProgram(programId: string): void {
  if (programId !== JUPITER_PROGRAM_ADDRESS) {
    throw Object.assign(
      new Error("JUPITER_PROGRAM_CHANGED"),
      {
        expected: JUPITER_PROGRAM_ADDRESS,
        got: programId,
        detail: "Jupiter swap program changed. Update JUPITER_PROGRAM_ADDRESS after manual review.",
      }
    );
  }
}
