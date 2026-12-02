import "server-only";
import { type Address, type Rpc, type Signature, type SolanaRpcApi } from "@solana/kit";
export async function verifyPayment(rpc: Rpc<SolanaRpcApi>, sig: Signature, x: {
  merchant: Address; usdcMint: Address; usdcTargetAtomic: bigint; reference: Address; memo: string; exact: boolean;
}): Promise<{ ok: true; slot: bigint; blockTime: bigint | null } | { ok: false; code: string }> {
  const tx = await rpc.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "jsonParsed" }).send();
  if (!tx) return { ok: false, code: "NOT_FOUND_YET" };
  if (!tx.meta) return { ok: false, code: "NO_META" };
  if (tx.meta.err !== null) return { ok: false, code: "TX_FAILED" };
  // With encoding "jsonParsed", accountKeys already include lookup-table addresses (each key has a `source`).
  const keys = new Set<string>(tx.transaction.message.accountKeys.map((k) => k.pubkey as string));
  if (!keys.has(x.reference)) return { ok: false, code: "REFERENCE_MISSING" };
  const pick = (arr: typeof tx.meta.preTokenBalances) => arr?.find((b) => b.owner === x.merchant && b.mint === x.usdcMint)?.uiTokenAmount.amount;
  const pre = BigInt(pick(tx.meta.preTokenBalances) ?? "0");
  const postStr = pick(tx.meta.postTokenBalances);
  if (postStr === undefined) return { ok: false, code: "MERCHANT_ATA_MISSING" };
  const delta = BigInt(postStr) - pre;
  if (x.exact ? delta !== x.usdcTargetAtomic : delta < x.usdcTargetAtomic) return { ok: false, code: "VERIFY_MISMATCH" };
  const memoOk = tx.transaction.message.instructions.some((ix) =>
    "parsed" in ix && ix.program === "spl-memo" && (ix.parsed as unknown) === x.memo); // spl-memo parses to a plain string
  if (!memoOk) return { ok: false, code: "MEMO_MISMATCH" };
  if (tx.transaction.signatures[0] !== sig) return { ok: false, code: "SIGNATURE_MISMATCH" };
  return { ok: true, slot: tx.slot, blockTime: tx.blockTime };
}
