import "server-only";
import {
  type Address, type Rpc, type SolanaRpcApi, type Base64EncodedWireTransaction,
  getBase64Encoder, getTransactionDecoder, getSignatureFromTransaction, getPublicKeyFromAddress, verifySignature,
} from "@solana/kit";
import { getTokenDecoder } from "@solana-program/token";
import { createHash } from "node:crypto";

export async function simulateForMerchantDelta(rpc: Rpc<SolanaRpcApi>, wire: Base64EncodedWireTransaction, merchantUsdcAta: Address, preAmount: bigint, sigVerify: boolean) {
  const accounts = { encoding: "base64" as const, addresses: [merchantUsdcAta] };
  // kit types make sigVerify:true and replaceRecentBlockhash:true mutually exclusive, so use two literal branches.
  const { value } = sigVerify
    ? await rpc.simulateTransaction(wire, { encoding: "base64", sigVerify: true, replaceRecentBlockhash: false, commitment: "confirmed", accounts }).send()
    : await rpc.simulateTransaction(wire, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts }).send();
  if (value.err) return { ok: false as const, err: value.err, logs: value.logs ?? [] };
  const acc = value.accounts?.[0];
  if (!acc) return { ok: false as const, err: "MERCHANT_ATA_MISSING", logs: value.logs ?? [] };
  const bytes = getBase64Encoder().encode(acc.data[0]);
  const post = getTokenDecoder().decode(bytes).amount;
  return { ok: true as const, delta: post - preAmount, unitsConsumed: value.unitsConsumed ?? null, logs: value.logs ?? [] };
}

export async function checkSignedTx(signedB64: string, expectedMessageSha256: string, shopper: Address) {
  const raw = getBase64Encoder().encode(signedB64);
  if (raw.length > 1232) throw new Error("TX_TOO_LARGE");
  const tx = getTransactionDecoder().decode(raw);
  const sha = createHash("sha256").update(Uint8Array.from(tx.messageBytes)).digest("hex");
  if (sha !== expectedMessageSha256) throw new Error("WALLET_MODIFIED_TX");
  const sigBytes = tx.signatures[shopper];
  if (!sigBytes) throw new Error("MISSING_SHOPPER_SIGNATURE");
  const ok = await verifySignature(await getPublicKeyFromAddress(shopper), sigBytes, tx.messageBytes);
  if (!ok) throw new Error("BAD_SIGNATURE");
  const otherSigners = Object.keys(tx.signatures).filter((k) => k !== shopper);
  if (otherSigners.length) throw new Error("UNEXPECTED_SIGNER");
  return { tx, signature: getSignatureFromTransaction(tx) };
}

export async function send(rpc: Rpc<SolanaRpcApi>, wire: Base64EncodedWireTransaction, first: boolean) {
  return rpc.sendTransaction(wire, { encoding: "base64", skipPreflight: !first, maxRetries: 0n, preflightCommitment: "confirmed" }).send();
}
