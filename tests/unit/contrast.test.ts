import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync("src/app/globals.css", "utf8");
const tok = (n: string) => css.match(new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{6})`))![1];
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("WCAG AA contrast of text tokens", () => {
  for (const bg of ["bg", "surface", "surface2"]) {
    for (const fg of ["text", "text2", "text3"]) {
      it(`${fg} on ${bg} >= 4.5:1`, () => expect(ratio(tok(fg), tok(bg))).toBeGreaterThanOrEqual(4.5));
    }
  }
  it("ink on accent >= 4.5:1", () => expect(ratio(tok("ink"), tok("accent"))).toBeGreaterThanOrEqual(4.5));
});
