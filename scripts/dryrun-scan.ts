/**
 * Scan-to-pay dry run: plays the wallet's side of a Solana Pay transaction request against a running AnyPay
 * (local `pnpm start` or the deployed URL) and simulates the returned tx. Nothing is signed or sent.
 *
 * Usage:
 *   DRYRUN_SHOPPER=<your pubkey> pnpm dryrun:scan <base-url> <paymentId> [tokenMint]
 *   e.g. pnpm dryrun:scan https://anypay.example.com Ab12...xyz So11111111111111111111111111111111111111112
 * Needs SOLANA_RPC_URL (and MERCHANT_WALLET for the merchant USDC delta) in .env.local.
 */
import "./load-env";
import { createSolanaRpc, address, getBase64Encoder, getTransactionDecoder, getCompiledTransactionMessageDecoder } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { simulateForMerchantDelta } from "../src/lib/solana/simulateAndSubmit";
import { solanaPayUrl } from "../src/lib/solanaPay/messages";

const DEFAULT_USDC = process.env.SOLANA_CLUSTER === "devnet" ? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" : "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDC_MINT = process.env.USDC_MINT ?? DEFAULT_USDC;
const [base, paymentId, mint = USDC_MINT] = process.argv.slice(2);
const SHOPPER = process.env.DRYRUN_SHOPPER;
const RPC_URL = process.env.SOLANA_RPC_URL;
const MERCHANT = process.env.MERCHANT_WALLET;

if (!base || !paymentId || !SHOPPER || !RPC_URL) {
  console.error("Usage: DRYRUN_SHOPPER=<pubkey> pnpm dryrun:scan <base-url> <paymentId> [tokenMint]  (SOLANA_RPC_URL in .env.local)");
  process.exit(1);
}

async function main() {
  const qr = solanaPayUrl(base, paymentId, mint);
  const link = decodeURIComponent(qr.slice("solana:".length));
  console.log(`\n=== AnyPay scan-to-pay dry run ===\nQR payload: ${qr}\nLink: ${link}\nShopper: ${SHOPPER}\n`);
  if (!link.startsWith("https://")) console.warn("! Wallets only accept https links. This works for a dry run, not for a real scan.\n");

  // 1. GET (what the wallet shows before asking for the tx)
  const g = await fetch(link, { headers: { accept: "application/json" } });
  const gBody = await g.json() as { label?: string; icon?: string; message?: string };
  console.log(`GET  ${g.status}  label=${gBody.label ?? "-"}  icon=${gBody.icon ?? "-"}  cors=${g.headers.get("access-control-allow-origin")}`);
  if (!g.ok) throw new Error(`GET failed: ${gBody.message}`);

  // 2. POST { account } (the wallet asks for the tx)
  const p = await fetch(link, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: SHOPPER }) });
  const pBody = await p.json() as { transaction?: string; message?: string; error?: { code: string; detail?: string } };
  console.log(`POST ${p.status}  message="${pBody.message ?? ""}"${pBody.error ? `  code=${pBody.error.code} ${pBody.error.detail ?? ""}` : ""}`);
  if (!p.ok || !pBody.transaction) process.exit(2);

  // 3. Decode + simulate like a wallet would (no signature)
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(pBody.transaction));
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  console.log(`tx: ${pBody.transaction.length} b64 chars, fee payer ${msg.staticAccounts[0]}, ${msg.staticAccounts.length} static accounts`);
  if (msg.staticAccounts[0] !== SHOPPER) throw new Error("fee payer is not the scanning account");

  const rpc = createSolanaRpc(RPC_URL!);
  if (MERCHANT) {
    const [ata] = await findAssociatedTokenPda({ owner: address(MERCHANT), mint: address(USDC_MINT), tokenProgram: TOKEN_PROGRAM_ADDRESS });
    const { value } = await rpc.getTokenAccountBalance(ata, { commitment: "confirmed" }).send();
    const sim = await simulateForMerchantDelta(rpc, pBody.transaction as Parameters<typeof simulateForMerchantDelta>[1], ata, BigInt(value.amount), false);
    if (!sim.ok) { console.error("simulation FAILED", sim.err, sim.logs.slice(-8)); process.exit(3); }
    console.log(`simulation OK: merchant +${sim.delta} USDC atomic, ${sim.unitsConsumed ?? "?"} CU`);
  }
  // 4. Status (should be awaiting_signature with the pending quote)
  const st = await fetch(`${base.replace(/\/$/, "")}/api/payments/${paymentId}/status`).then((r) => r.json());
  console.log("status:", JSON.stringify(st));
  console.log("\nDry run complete. Nothing was signed or sent.");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
