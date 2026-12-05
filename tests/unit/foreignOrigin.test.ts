import { describe, it, expect, afterEach } from "vitest";
import { hasForeignOrigin } from "@/lib/security/headers";

const req = (h: Record<string, string>) => new Request("https://anypay.example/api/x", { method: "POST", headers: h });

describe("hasForeignOrigin", () => {
  const prev = process.env.APP_ORIGIN;
  afterEach(() => { if (prev === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = prev; });

  it("passes when there is no Origin header (curl, server-to-server)", () => {
    expect(hasForeignOrigin(req({}))).toBe(false);
  });
  it("passes when Origin matches the Host header", () => {
    expect(hasForeignOrigin(req({ origin: "https://anypay.example", host: "anypay.example" }))).toBe(false);
  });
  it("passes when Origin matches APP_ORIGIN", () => {
    process.env.APP_ORIGIN = "https://pay.example.com";
    expect(hasForeignOrigin(req({ origin: "https://pay.example.com", host: "internal:3000" }))).toBe(false);
  });
  it("rejects a different site", () => {
    expect(hasForeignOrigin(req({ origin: "https://evil.example", host: "anypay.example" }))).toBe(true);
  });
  it("rejects a malformed or null Origin", () => {
    expect(hasForeignOrigin(req({ origin: "null", host: "anypay.example" }))).toBe(true);
  });
});
