/**
 * Mainnet dry-run: simulates a payment end-to-end WITHOUT signing.
 * Usage: pnpm dryrun
 * Requires: .env.local with all 6 required vars set, DRYRUN_SHOPPER set to your public address.
 */
import "./load-env";
import { createSolanaRpc, address } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import Decimal from "decimal.js";
import { getFiatRate } from "../src/lib/coingecko/client";
import { getTokenPrices, getTokensMulti } from "../src/lib/coingecko/client";
import { jupiterBuild } from "../src/lib/jupiter/client";
import { buildPaymentTx } from "../src/lib/solana/buildPaymentTx";
import { simulateForMerchantDelta } from "../src/lib/solana/simulateAndSubmit";
import { fiatToUsdcAtomic } from "../src/lib/money/fiat";
import { ceilDiv, toScaledBigint } from "../src/lib/money/units";

const RPC_URL = process.env.SOLANA_RPC_URL!;
/** Destination owner for the dry run (e.g. a PAJ order address). Nothing is signed or sent. */
const MERCHANT = process.env.DRYRUN_DESTINATION!;
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; // mainnet USDC
const SHOPPER = process.env.DRYRUN_SHOPPER!;
const FIAT_AMOUNT = process.argv[2] ?? "1000";
const FIAT_CURRENCY = process.argv[3] ?? "ngn";
const INPUT_MINT = process.argv[4] ?? "So11111111111111111111111111111111111111112"; // wSOL

if (!RPC_URL || !MERCHANT || !SHOPPER) {
  console.error("Set SOLANA_RPC_URL, DRYRUN_DESTINATION, DRYRUN_SHOPPER in .env.local");
  process.exit(1);
}

async function main() {
  console.log(`\n=== AnyPay Dry Run ===`);
  console.log(`Fiat: ${FIAT_AMOUNT} ${FIAT_CURRENCY.toUpperCase()}`);
  console.log(`Input token: ${INPUT_MINT}`);
  console.log(`Shopper: ${SHOPPER}`);
  console.log(`Merchant: ${MERCHANT}\n`);

  const rpc = createSolanaRpc(RPC_URL);

  // 1. Fiat → USDC rate
  console.log("1. Fetching CoinGecko fiat rate…");
  const rate = await getFiatRate(FIAT_CURRENCY);
  const usdcTarget = fiatToUsdcAtomic(new Decimal(FIAT_AMOUNT), rate.fiatPerUsdc);
  console.log(`   1 USDC = ${rate.fiatPerUsdc} ${FIAT_CURRENCY.toUpperCase()}`);
  console.log(`   USDC target: ${(Number(usdcTarget) / 1e6).toFixed(6)} USDC (${usdcTarget} atomic)`);

  // 2. CoinGecko token price
  console.log("\n2. Fetching CoinGecko token price…");
  const isDirectUsdc = INPUT_MINT === USDC_MINT;
  let cgPrice = "0";
  if (!isDirectUsdc) {
    const prices = await getTokenPrices([INPUT_MINT]);
    cgPrice = prices[INPUT_MINT] ?? "0";
    console.log(`   CoinGecko price: $${cgPrice}`);
    if (!cgPrice || cgPrice === "0") { console.error("   NO_PRICE — no CoinGecko price for this mint"); process.exit(1); }
  }

  // 3. Jupiter /build
  console.log("\n3. Sizing input and calling Jupiter /build…");
  let jupBuild = null;
  let inAmount = usdcTarget;
  if (!isDirectUsdc) {
    const DEC = 9; // wSOL
    const bufferBps = BigInt(50 + 30);
    const cgScaled = toScaledBigint(new Decimal(cgPrice), 6);
    let x = ceilDiv(usdcTarget * BigInt(10 ** DEC) * (10_000n + bufferBps), cgScaled * 10_000n);

    for (let i = 0; i < 4; i++) {
      jupBuild = await jupiterBuild({ inputMint: INPUT_MINT, outputMint: USDC_MINT, amount: x.toString(), taker: SHOPPER, slippageBps: 50 });
      const minOut = BigInt(jupBuild.otherAmountThreshold);
      if (minOut >= usdcTarget) { inAmount = x; break; }
      x = ceilDiv(x * usdcTarget * 10_050n, minOut * 10_000n);
    }

    console.log(`   Route: ${jupBuild?.routePlan.map((r: { swapInfo: { label: string } }) => r.swapInfo.label).join(" → ")}`);
    console.log(`   In amount: ${(Number(inAmount) / 1e9).toFixed(6)} SOL (${inAmount} lamports)`);
    console.log(`   Min out: ${(Number(BigInt(jupBuild!.otherAmountThreshold)) / 1e6).toFixed(6)} USDC`);
    console.log(`   Price impact: ${(parseFloat(jupBuild!.priceImpactPct) * 100).toFixed(4)}%`);
    console.log(`   USDC target met: ${BigInt(jupBuild!.otherAmountThreshold) >= usdcTarget ? "✓ YES" : "✗ NO"}`);
  }

  // 4. Build transaction
  console.log("\n4. Building transaction…");
  const [merchantUsdcAta] = await findAssociatedTokenPda({
    owner: address(MERCHANT), mint: address(USDC_MINT), tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const refKp = await (await import("@solana/kit")).generateKeyPair();
  const referenceAddress = refKp.publicKey.toString();
  const paymentId = "dryrun-payment-id-00000";
  const attemptId = "dryrun-attempt-id-00000";
  const memo = `anypay:${paymentId}:${attemptId}`;

  const txResult = await buildPaymentTx({
    rpc, shopper: address(SHOPPER), merchant: address(MERCHANT), usdcMint: address(USDC_MINT),
    usdcTargetAtomic: usdcTarget, reference: address(referenceAddress), memo, build: jupBuild, computeUnitLimit: 1_400_000,
  });
  console.log(`   Transaction size: ${txResult.sizeBytes} bytes (max 1232)`);
  if (txResult.sizeBytes > 1232) console.error("   ⚠ TX TOO LARGE");
  else console.log(`   Size: ✓ OK`);

  // 5. Simulate
  console.log("\n5. Simulating (no signing)…");
  const { value: preBalVal } = await rpc.getTokenAccountBalance(merchantUsdcAta, { commitment: "confirmed" }).send();
  const preAmount = BigInt(preBalVal.amount);
  const sim = await simulateForMerchantDelta(
    rpc, txResult.wireBase64 as Parameters<typeof simulateForMerchantDelta>[1],
    merchantUsdcAta, preAmount, false
  );
  if (!sim.ok) {
    console.error(`   Simulation FAILED: ${JSON.stringify(sim.err)}`);
    console.error(`   Logs:\n${sim.logs.join("\n")}`);
    process.exit(1);
  }
  console.log(`   Merchant delta: ${sim.delta} atomic USDC`);
  console.log(`   Target: ${usdcTarget} atomic USDC`);
  console.log(`   Delta >= target: ${sim.delta >= usdcTarget ? "✓ YES" : "✗ NO — FAIL"}`);
  console.log(`   CU consumed: ${sim.unitsConsumed}`);

  console.log("\n=== Dry run complete ===\n");
  if (sim.delta < usdcTarget) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
