import { describe, it, expect } from "vitest";
import { nextDelay, onlineReducer } from "@/lib/ui/poll";
describe("poll back-off", () => {
  it("uses the base delay on success and doubles on failures up to the cap", () => {
    expect(nextDelay(0, 3000)).toBe(3000);
    expect(nextDelay(1, 3000)).toBe(6000);
    expect(nextDelay(2, 3000)).toBe(12000);
    expect(nextDelay(3, 3000)).toBe(24000);
    expect(nextDelay(4, 3000)).toBe(30000);
    expect(nextDelay(50, 3000)).toBe(30000);
  });
  it("online reducer", () => { expect(onlineReducer(true, "offline")).toBe(false); expect(onlineReducer(false, "online")).toBe(true); });
});
