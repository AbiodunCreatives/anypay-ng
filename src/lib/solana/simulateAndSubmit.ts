import "server-only";
import { type Address, type Rpc, type SolanaRpcApi, type Base64EncodedWireTransaction, getBase64Encoder } from "@solana/kit";
import { getTokenDecoder } from "@solana-program/token";

// Pre-sign simulation only. The shopper's wallet signs and submits the tx itself (Solana Pay transaction request);
// the server finds it by reference and verifies it on chain (src/lib/solana/verify.ts).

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
