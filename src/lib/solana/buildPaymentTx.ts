import "server-only";
import {
  address, type Address, AccountRole, type Instruction, type Rpc, type SolanaRpcApi,
  createTransactionMessage, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions, compressTransactionMessageUsingAddressLookupTables,
  compileTransaction, getBase64EncodedWireTransaction, getBase64Encoder, getBase58Decoder, createNoopSigner, pipe,
  getTransactionEncoder, blockhash as toBlockhash, type Blockhash,
} from "@solana/kit";
import {
  getTransferCheckedInstruction, findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { getAddMemoInstruction } from "@solana-program/memo";
import { getSetComputeUnitLimitInstruction } from "@solana-program/compute-budget";

/** Jupiter /build instruction shape (Swap API V2). */
export type JupIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };
export type JupBuild = {
  inAmount: string; outAmount: string; otherAmountThreshold: string; slippageBps: number; priceImpactPct: string;
  computeBudgetInstructions: JupIx[]; setupInstructions: JupIx[]; swapInstruction: JupIx;
  cleanupInstruction: JupIx | null; otherInstructions: JupIx[]; tipInstruction: JupIx | null;
  addressesByLookupTableAddress: Record<string, string[]> | null;
  blockhashWithMetadata: { blockhash: number[]; lastValidBlockHeight: number };
};

const b64 = getBase64Encoder();
export function toKitIx(ix: JupIx): Instruction {
  return {
    programAddress: address(ix.programId),
    accounts: ix.accounts.map((a) => ({
      address: address(a.pubkey),
      role: a.isSigner
        ? (a.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER)
        : (a.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY),
    })),
    data: b64.encode(ix.data),
  };
}

export async function buildPaymentTx(p: {
  rpc: Rpc<SolanaRpcApi>;
  shopper: Address; merchant: Address; usdcMint: Address;
  usdcTargetAtomic: bigint; reference: Address; memo: string;
  build: JupBuild | null;              // null => direct-USDC path
  computeUnitLimit: number;            // 1_400_000 for the first simulation, then 1.2x unitsConsumed
}) {
  const shopperSigner = createNoopSigner(p.shopper);
  const [shopperUsdcAta] = await findAssociatedTokenPda({ owner: p.shopper, mint: p.usdcMint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const [merchantUsdcAta] = await findAssociatedTokenPda({ owner: p.merchant, mint: p.usdcMint, tokenProgram: TOKEN_PROGRAM_ADDRESS });

  const transfer = getTransferCheckedInstruction({
    source: shopperUsdcAta, mint: p.usdcMint, destination: merchantUsdcAta,
    authority: shopperSigner, amount: p.usdcTargetAtomic, decimals: 6,
  });
  // Solana Pay-style reference: extra read-only, non-signer account on the transfer instruction.
  const transferWithRef: Instruction = { ...transfer, accounts: [...transfer.accounts, { address: p.reference, role: AccountRole.READONLY }] };
  // The destination is a PAJ order address that may not hold a USDC account yet: create it (idempotent, shopper pays rent).
  const createMerchantUsdc = getCreateAssociatedTokenIdempotentInstruction({
    payer: shopperSigner, owner: p.merchant, mint: p.usdcMint, ata: merchantUsdcAta, tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const memo = getAddMemoInstruction({ memo: p.memo });
  const cuLimit = getSetComputeUnitLimitInstruction({ units: p.computeUnitLimit });

  let ixs: Instruction[];
  let lifetime: { blockhash: Blockhash; lastValidBlockHeight: bigint };
  if (p.build) {
    const b = p.build;
    if (b.tipInstruction) throw new Error("UNEXPECTED_TIP_INSTRUCTION");
    const createShopperUsdc = getCreateAssociatedTokenIdempotentInstruction({
      payer: shopperSigner, owner: p.shopper, mint: p.usdcMint, ata: shopperUsdcAta, tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    ixs = [
      cuLimit,
      ...b.computeBudgetInstructions.map(toKitIx),
      ...b.setupInstructions.map(toKitIx),
      createShopperUsdc,
      toKitIx(b.swapInstruction),
      createMerchantUsdc,
      transferWithRef,
      ...(b.cleanupInstruction ? [toKitIx(b.cleanupInstruction)] : []),
      ...b.otherInstructions.map(toKitIx),
      memo,
    ];
    lifetime = {
      blockhash: toBlockhash(getBase58Decoder().decode(Uint8Array.from(b.blockhashWithMetadata.blockhash))),
      lastValidBlockHeight: BigInt(b.blockhashWithMetadata.lastValidBlockHeight),
    };
  } else {
    ixs = [cuLimit, createMerchantUsdc, transferWithRef, memo];
    const { value } = await p.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    lifetime = { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight };
  }

  const alts: Record<Address, Address[]> = {};
  for (const [k, v] of Object.entries(p.build?.addressesByLookupTableAddress ?? {})) alts[address(k)] = v.map((a) => address(a));

  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(p.shopper, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
    (m) => compressTransactionMessageUsingAddressLookupTables(m, alts),
  );
  const tx = compileTransaction(message);
  const wire = getBase64EncodedWireTransaction(tx);
  const sizeBytes = getTransactionEncoder().encode(tx).length;
  if (sizeBytes > 1232) throw Object.assign(new Error("TX_TOO_LARGE"), { sizeBytes });
  return { tx, wireBase64: wire, sizeBytes, merchantUsdcAta, shopperUsdcAta, lastValidBlockHeight: lifetime.lastValidBlockHeight };
}
