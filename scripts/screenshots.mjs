// Headless screenshots of the main screens with demo data (no wallet, no API keys). Every image is a demo render.
// Usage: start the app (`pnpm build && pnpm start -p 3123`) with seeded .data/ payments, then
//   SHOT_BASE=http://localhost:3123 SHOT_OUT=docs/screenshots SHOT_PREFIX=after node scripts/screenshots.mjs
// CHROME_PATH overrides the browser binary (defaults to Playwright's bundled Chromium).
import { chromium } from "@playwright/test";

const base = process.env.SHOT_BASE ?? "http://localhost:3123";
const out = process.env.SHOT_OUT ?? "docs/screenshots";
const prefix = process.env.SHOT_PREFIX ?? "after";
const openId = process.env.SHOT_OPEN_ID ?? "demoOpenPayment0000001";
const paidId = process.env.SHOT_PAID_ID ?? "demoPaidPayment0000001";

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const viewports = { mobile: { width: 390, height: 844 }, desktop: { width: 1280, height: 860 } };

async function shot(name, path, vp, setup) {
  const ctx = await browser.newContext({ viewport: viewports[vp], deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  if (setup) await setup(page);
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  if (setup?.after) await setup.after(page);
  await page.screenshot({ path: `${out}/${prefix}-${name}.png`, fullPage: true });
  await ctx.close();
}

await shot("landing-desktop", "/", "desktop");
await shot("landing-mobile", "/", "mobile");
await shot("merchant-new", "/merchant/new", "mobile");
const mockCreate = async (page) => {
  await page.route("**/api/payments", (r) => r.fulfill({ status: 201, contentType: "application/json",
    body: JSON.stringify({ url: `${base}/pay/${openId}` }) }));
};
mockCreate.after = async (page) => {
  const amount = page.locator("#amount");
  if (await amount.count()) {
    await amount.fill("15000");
    await page.locator("#admin").fill("demo-admin-token");
    await page.getByRole("button", { name: /create payment link/i }).click();
  } else {
    // pre-redesign form used contentEditable divs
    const eds = page.locator("[contenteditable]");
    await eds.nth(0).click(); await page.keyboard.type("15000");
    await eds.nth(1).click(); await page.keyboard.type("demo-admin-token");
    await page.getByRole("button", { name: /create payment link/i }).click();
  }
  await page.waitForTimeout(800);
};
await shot("merchant-link-ready", "/merchant/new", "mobile", mockCreate);
// Scan-to-pay checkout. Token verdicts and the "wallet scanned" status are mocked demo data (no API keys here).
const USDC_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const SOL = "So11111111111111111111111111111111111111112";
const demoTokens = [
  { mint: USDC_DEVNET, symbol: "USDC", name: "USD Coin", logoUrl: null, decimals: 6, priceUsd: "1", estimateAtomic: "10380000", verdict: "go", stops: [], cautions: [], reasons: [] },
  { mint: SOL, symbol: "SOL", name: "Solana", logoUrl: null, decimals: 9, priceUsd: "150", estimateAtomic: "69548400", verdict: "go", stops: [], cautions: [], reasons: [] },
  { mint: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", symbol: "THINCOIN", name: "Thin Coin", logoUrl: null, decimals: 6, priceUsd: "0.5", estimateAtomic: null, verdict: "stop", stops: ["THIN_LIQUIDITY"], cautions: [], reasons: ["THIN_LIQUIDITY"] },
];
const mockTokens = (status) => async (page) => {
  await page.route("**/api/payments/*/tokens*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ tokens: demoTokens }) }));
  await page.route("**/api/payments/*/status", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(status) }));
};
const created = { status: "created" };
const choose = mockTokens(created);
choose.after = async (page) => { await page.getByRole("button", { name: /change token/i }).click(); await page.waitForTimeout(300); };
await shot("checkout-choose", `/pay/${openId}`, "mobile", choose);
await shot("checkout-scan", `/pay/${openId}`, "desktop", mockTokens(created));
const mobileUa = async (page) => { await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" })); await mockTokens(created)(page); };
await shot("checkout-scan-mobile", `/pay/${openId}`, "mobile", mobileUa);
await shot("checkout-approve", `/pay/${openId}`, "mobile", mockTokens({ status: "awaiting_signature",
  pending: { attemptId: "demo", inputMint: USDC_DEVNET, symbol: "USDC", decimals: 6, payAmountAtomic: "10380000", quoteExpiresAt: Date.now() + 24_000 } }));
await shot("checkout-confirming", `/pay/${openId}`, "mobile", mockTokens({ status: "submitted", signature: "demo" }));
await shot("checkout-confirmed", `/pay/${paidId}`, "mobile");
await shot("receipt", `/pay/${paidId}/receipt`, "mobile");
await browser.close();
console.log("screenshots written to", out);
