/**
 * scripts/create-ata.js
 *
 * Creates the devnet USDC Associated Token Account for the merchant wallet.
 * Run AFTER funding the merchant wallet via https://faucet.solana.com
 *
 * Usage:
 *   node scripts/create-ata.js
 */

const { Keypair, Connection, PublicKey, Transaction, sendAndConfirmTransaction, SystemProgram } = require("@solana/web3.js");
const fs = require("fs");
const path = require("path");

const TOKEN_PROGRAM   = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM     = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const DEVNET_USDC     = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const DEVNET_RPC      = "https://api.devnet.solana.com";

function deriveATA(owner, mint) {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()],
    ATA_PROGRAM
  )[0];
}

function createATAInstruction(payer, ata, owner, mint) {
  // Manual ATA init instruction (equivalent to spl-token create-account)
  const { TransactionInstruction } = require("@solana/web3.js");
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer,       isSigner: true,  isWritable: true  },
      { pubkey: ata,         isSigner: false, isWritable: true  },
      { pubkey: owner,       isSigner: false, isWritable: false },
      { pubkey: mint,        isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM,           isSigner: false, isWritable: false },
    ],
    data: Buffer.alloc(0),
  });
}

async function main() {
  const keypairPath = path.join(__dirname, "..", ".merchant-keypair.json");
  if (!fs.existsSync(keypairPath)) {
    console.error("ERROR: .merchant-keypair.json not found. Run the keypair generation first.");
    process.exit(1);
  }

  const { secret_base64, pubkey } = JSON.parse(fs.readFileSync(keypairPath, "utf8"));
  const secretKey = Buffer.from(secret_base64, "base64");
  const merchant  = Keypair.fromSecretKey(secretKey);

  console.log("Merchant wallet:", merchant.publicKey.toBase58());

  const connection = new Connection(DEVNET_RPC, "confirmed");

  // Check balance
  const balance = await connection.getBalance(merchant.publicKey);
  console.log("SOL balance:", (balance / 1e9).toFixed(4), "SOL");

  if (balance < 10_000_000) { // < 0.01 SOL
    console.error("\nERROR: Not enough SOL. Fund this wallet first:");
    console.error("  1. Go to https://faucet.solana.com");
    console.error("  2. Select Devnet, paste address:", merchant.publicKey.toBase58());
    console.error("  3. Request 2 SOL, then re-run this script.");
    process.exit(1);
  }

  const ata = deriveATA(merchant.publicKey, DEVNET_USDC);
  console.log("USDC ATA address:", ata.toBase58());

  // Check if ATA already exists
  const ataInfo = await connection.getAccountInfo(ata);
  if (ataInfo !== null) {
    console.log("✓ ATA already exists — nothing to do.");
    console.log("\n.env.local is ready. Restart pnpm dev and try creating a payment.");
    return;
  }

  // Create ATA
  console.log("Creating ATA...");
  const ix  = createATAInstruction(merchant.publicKey, ata, merchant.publicKey, DEVNET_USDC);
  const tx  = new Transaction().add(ix);
  const sig = await sendAndConfirmTransaction(connection, tx, [merchant], { commitment: "confirmed" });
  console.log("✓ ATA created:", sig);
  console.log("  Solscan: https://solscan.io/tx/" + sig + "?cluster=devnet");
  console.log("\n.env.local is ready. Restart pnpm dev and try creating a payment.");
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
