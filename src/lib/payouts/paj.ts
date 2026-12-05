import type { PayoutsProvider } from "./types";

/**
 * Real PAJ Cash provider. NOT WIRED YET: this is the seam where the PAJ v2 calls go (see the interface docs in
 * ./types.ts and docs/HANDOFF.md "Wiring real PAJ"). It refuses to run so nothing can pretend to pay out.
 */
export class PajPayouts implements PayoutsProvider {
  readonly mode = "paj" as const;
  private nope(): never { throw new Error("PAJ_NOT_WIRED"); }
  getBanks(): Promise<never> { return this.nope(); }
  resolveAccount(): Promise<never> { return this.nope(); }
  createOfframpOrder(): Promise<never> { return this.nope(); }
  getOrderStatus(): Promise<never> { return this.nope(); }
  parseWebhook(): never { return this.nope(); }
}
