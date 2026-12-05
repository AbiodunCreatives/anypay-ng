// Headless screenshots of the main screens with demo data (no wallet, no API keys).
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
await shot("checkout", `/pay/${openId}`, "mobile");
await shot("checkout-confirmed", `/pay/${paidId}`, "mobile");
await shot("receipt", `/pay/${paidId}/receipt`, "mobile");
await browser.close();
console.log("screenshots written to", out);
