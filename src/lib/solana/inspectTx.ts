import "server-only";
import {
  type Address, type Rpc, type SolanaRpcApi, type Transaction,
  getCompiledTransactionMessageDecoder, decompileTransactionMessageFetchingLookupTables,
} from "@solana/kit";
import {
  TOKEN_PROGRAM_ADDRESS, identifyTokenInstruction, TokenInstruction, parseTransferCheckedInstruction,
} from "@solana-program/token";
import { MEMO_PROGRAM_ADDRESS } from "@solana-program/memo";
import { COMPUTE_BUDGET_PROGRAM_ADDRESS } from "@solana-program/compute-budget";

const SYSTEM: string = "11111111111111111111111111111111";
const TOKEN_2022: string = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"; // base instruction discriminators match classic Token
const ATA: string = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export type InspectExpect = {
  shopper: Address; merchantUsdcAta: Address; usdcMint: Address; usdcTargetAtomic: bigint;
  reference: Address; memo: string; jupiterProgram: Address; plan: "A" | "direct";
};

export async function inspectTx(rpc: Rpc<SolanaRpcApi>, tx: Transaction, e: InspectExpect): Promise<void> {
  const compiled = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  const msg = await decompileTransactionMessageFetchingLookupTables(compiled, rpc);
  const fail = (why: string): never => { throw Object.assign(new Error("UNSAFE_TX"), { why }); };

  if (msg.feePayer.address !== e.shopper) fail("FEE_PAYER");
  const signers = Object.keys(tx.signatures);
  if (signers.length !== 1 || signers[0] !== e.shopper) fail("SIGNERS");

  const allowed = new Set<string>([COMPUTE_BUDGET_PROGRAM_ADDRESS, SYSTEM, TOKEN_PROGRAM_ADDRESS, TOKEN_2022, ATA, MEMO_PROGRAM_ADDRESS, e.jupiterProgram]);
  let transfers = 0, memos = 0;
  for (const ix of msg.instructions) {
    const pid = ix.programAddress as string;
    if (!allowed.has(pid)) fail(`PROGRAM_NOT_ALLOWED:${pid}`);
    if (pid === e.jupiterProgram && e.plan === "direct") fail("UNEXPECTED_SWAP");
    if (pid === TOKEN_PROGRAM_ADDRESS || pid === TOKEN_2022) {
      if (!ix.data) fail("TOKEN_IX_NO_DATA");
      const kind = identifyTokenInstruction(ix.data!);
      if ([TokenInstruction.Approve, TokenInstruction.ApproveChecked, TokenInstruction.SetAuthority].includes(kind)) fail("FORBIDDEN_TOKEN_IX");
      if (kind === TokenInstruction.TransferChecked && pid === TOKEN_PROGRAM_ADDRESS) {
        const t = parseTransferCheckedInstruction(ix as Parameters<typeof parseTransferCheckedInstruction>[0]);
        if (t.accounts.destination.address !== e.merchantUsdcAta) continue; // could be a Jupiter-internal hop; only ours targets the merchant
        transfers++;
        if (t.accounts.mint.address !== e.usdcMint) fail("TRANSFER_MINT");
        if (t.data.amount !== e.usdcTargetAtomic) fail("TRANSFER_AMOUNT");
        if (t.data.decimals !== 6) fail("TRANSFER_DECIMALS");
        if (t.accounts.authority.address !== e.shopper) fail("TRANSFER_AUTHORITY");
        if (!(ix.accounts ?? []).some((a) => a.address === e.reference)) fail("REFERENCE_MISSING");
      }
      // CloseAccount: owner and destination must be the shopper (wSOL unwrap). Check accounts[1] (destination) and accounts[2] (owner).
      if (kind === TokenInstruction.CloseAccount) {
        const accs = ix.accounts ?? [];
        if (accs[1]?.address !== e.shopper || accs[2]?.address !== e.shopper) fail("CLOSE_ACCOUNT_TARGET");
      }
    }
    if (pid === MEMO_PROGRAM_ADDRESS) {
      memos++;
      if (new TextDecoder().decode(ix.data) !== e.memo) fail("MEMO");
    }
  }
  if (transfers !== 1) fail(`MERCHANT_TRANSFERS:${transfers}`);
  if (memos !== 1) fail(`MEMOS:${memos}`);
  // System program rules (Transfer only shopper -> shopper's wSOL ATA, no Assign) and CU price cap: implement with
  // identifySystemInstruction / parseTransferSolInstruction from @solana-program/system and the compute-budget parsers.
}
