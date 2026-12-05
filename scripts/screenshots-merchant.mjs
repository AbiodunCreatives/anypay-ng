// Headless demo renders of every merchant + buyer screen. Demo data only (scripts/seed-demo.ts); payouts are simulated.
// Usage: seed (`tsx --conditions=react-server scripts/seed-demo.ts`), start the app on :3123, then
//   SHOT_BASE=http://localhost:3123 SHOT_OUT=docs/screenshots node scripts/screenshots-merchant.mjs
import { chromium } from "@playwright/test";

const base = process.env.SHOT_BASE ?? "http://localhost:3123";
const out = process.env.SHOT_OUT ?? "docs/screenshots";
const SESSION = "demo-session-token-screenshots-0001";
const OPEN = "demoOpenPayment0000001", PAID = "demoPaidPayment0000001";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const VP = { mobile: { width: 390, height: 844 }, desktop: { width: 1280, height: 860 } };
const host = new URL(base).hostname;

async function ctxFor(vp, signedIn) {
  const ctx = await browser.newContext({ viewport: VP[vp], deviceScaleFactor: 2 });
  if (signedIn) await ctx.addCookies([{ name: "anypay_session", value: SESSION, domain: host, path: "/" }]);
  return ctx;
}
async function shot(name, path, vp = "mobile", { signedIn = true, setup, after, full = true } = {}) {
  const ctx = await ctxFor(vp, signedIn);
  const page = await ctx.newPage();
  if (setup) await setup(page);
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  if (after) await after(page);
  await page.screenshot({ path: `${out}/demo-${name}.png`, fullPage: full });
  await ctx.close();
  console.log("ok", name);
}

// ── landing
await shot("landing-mobile", "/", "mobile", { signedIn: false });
await shot("landing-desktop", "/", "desktop", { signedIn: false });

// ── onboarding, end to end through the real API (mock auth + mock PAJ)
{
  const ctx = await ctxFor("mobile", false);
  const page = await ctx.newPage();
  await page.goto(base + "/merchant/signup", { waitUntil: "networkidle" });
  await page.screenshot({ path: `${out}/demo-onboarding-1-signup.png`, fullPage: true });
  await page.getByLabel("Business name").fill("Funke Phones");
  await page.getByLabel(/email or phone/i).fill("0809" + String(Math.floor(1000000 + Math.random() * 8999999)));
  await page.getByRole("button", { name: /send me a code/i }).click();
  await page.getByLabel("6-digit code").waitFor();
  await page.getByLabel("6-digit code").fill("12345"); // the sixth digit submits automatically
  await page.screenshot({ path: `${out}/demo-onboarding-2-code.png`, fullPage: true });
  await page.getByLabel("6-digit code").fill("123456");
  await page.waitForURL("**/merchant/onboarding/bank");
  await page.getByRole("button", { name: /select your bank/i }).click();
  await page.getByLabel("Search banks").fill("zen");
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/demo-onboarding-3-bank-picker.png`, fullPage: false });
  await page.getByRole("option", { name: /zenith/i }).click();
  await page.getByLabel("Account number").fill("2087654321");
  await page.getByText("Account name", { exact: true }).waitFor();
  await page.screenshot({ path: `${out}/demo-onboarding-4-bank-verified.png`, fullPage: true });
  await page.getByRole("button", { name: /yes, this is my account/i }).click();
  await page.waitForURL("**/merchant/onboarding/done");
  await page.getByText(/you.re all set, Funke/i).waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/demo-onboarding-5-done.png`, fullPage: true });
  // not-found state
  await page.goto(base + "/merchant/bank", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /change bank account/i }).click();
  await page.getByRole("button", { name: /select your bank/i }).click();
  await page.getByRole("option", { name: /guaranty/i }).click();
  await page.getByLabel("Account number").fill("1234560000");
  await page.getByText(/couldn.t find that account/i).waitFor();
  await page.screenshot({ path: `${out}/demo-bank-not-found.png`, fullPage: true });
  await ctx.close();
}

// ── dashboard etc. (seeded merchant)
await shot("dashboard-mobile", "/merchant", "mobile", { full: false });
await shot("dashboard-desktop", "/merchant", "desktop", { full: false });
await shot("payments", "/merchant/payments", "mobile", { full: false, after: async (p) => { await p.getByRole("button", { name: "Paid" }).click(); } });
await shot("new-payment", "/merchant/new", "mobile", {
  after: async (p) => {
    for (const k of ["1", "5", "0", "0", "0"]) await p.getByRole("button", { name: k, exact: true }).click();
    await p.getByLabel(/note/i).fill("Phone case");
  },
});
const statusMock = (body) => async (page) => {
  await page.route("**/api/payments/*/status", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }));
};
await shot("payment-ready", `/merchant/payments/${OPEN}`, "mobile", { setup: statusMock({ status: "created" }) });
await shot("payment-paid", `/merchant/payments/${PAID}`, "mobile", { setup: statusMock({ status: "confirmed", signature: "demo" }) });
await shot("bank", "/merchant/bank", "mobile", { full: false });
await shot("settings", "/merchant/settings", "mobile", { full: false });

// ── buyer side (no session). Token verdicts and wallet status are mocked demo data.
const SOL = "So11111111111111111111111111111111111111112", USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const tokens = [
  { mint: USDC, symbol: "USDC", name: "USD Coin", logoUrl: null, decimals: 6, priceUsd: "1", estimateAtomic: "10380000", verdict: "go", stops: [], cautions: [], reasons: [] },
  { mint: SOL, symbol: "SOL", name: "Solana", logoUrl: null, decimals: 9, priceUsd: "150", estimateAtomic: "69548400", verdict: "go", stops: [], cautions: [], reasons: [] },
  { mint: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", symbol: "THINCOIN", name: "Thin Coin", logoUrl: null, decimals: 6, priceUsd: "0.5", estimateAtomic: null, verdict: "stop", stops: ["THIN_LIQUIDITY"], cautions: [], reasons: ["THIN_LIQUIDITY"] },
];
const buyer = (status) => async (page) => {
  await page.route("**/api/payments/*/tokens*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ tokens }) }));
  await page.route("**/api/payments/*/status", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(status) }));
};
await shot("buyer-checkout-scan", `/pay/${OPEN}`, "mobile", { signedIn: false, setup: buyer({ status: "created" }) });
await shot("buyer-checkout-desktop", `/pay/${OPEN}`, "desktop", { signedIn: false, setup: buyer({ status: "created" }) });
await shot("buyer-checkout-choose", `/pay/${OPEN}`, "mobile", { signedIn: false, setup: buyer({ status: "created" }),
  after: async (p) => { await p.getByRole("button", { name: /change token/i }).click(); await p.waitForTimeout(300); } });
await shot("buyer-confirming", `/pay/${OPEN}`, "mobile", { signedIn: false, setup: buyer({ status: "submitted", signature: "demo" }) });
await shot("buyer-paid", `/pay/${PAID}`, "mobile", { signedIn: false });
await shot("buyer-receipt", `/pay/${PAID}/receipt`, "mobile", { signedIn: false });
await browser.close();
console.log("done");
