import "server-only";
import {
  type Address, type Rpc, type SolanaRpcApi, type Transaction,
  getCompiledTransactionMessageDecoder, decompileTransactionMessageFetchingLookupTables,
} from "@solana/kit";
import {
  TOKEN_PROGRAM_ADDRESS, identifyTokenInstruction, TokenInstruction, parseTransferCheckedInstruction,
} from "@solana-program/token";
import { MEMO_PROGRAM_ADDRESS } from "@solana-program/memo";
import {
  COMPUTE_BUDGET_PROGRAM_ADDRESS, identifyComputeBudgetInstruction, ComputeBudgetInstruction,
  parseSetComputeUnitPriceInstruction,
} from "@solana-program/compute-budget";
import { identifySystemInstruction, SystemInstruction, parseTransferSolInstruction } from "@solana-program/system";
import { findAssociatedTokenPda } from "@solana-program/token";
import { MAX_CU_PRICE_MICROLAMPORTS, WSOL_MINT } from "@/config/constants";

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
  const [shopperWsolAta] = await findAssociatedTokenPda({
    owner: e.shopper, mint: WSOL_MINT as Address, tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  let transfers = 0, memos = 0;
  for (const ix of msg.instructions) {
    const pid = ix.programAddress as string;
    if (!allowed.has(pid)) fail(`PROGRAM_NOT_ALLOWED:${pid}`);
    if (pid === e.jupiterProgram && e.plan === "direct") fail("UNEXPECTED_SWAP");
    if (pid === COMPUTE_BUDGET_PROGRAM_ADDRESS) {
      if (!ix.data) fail("CU_IX_NO_DATA");
      if (identifyComputeBudgetInstruction(ix.data!) === ComputeBudgetInstruction.SetComputeUnitPrice) {
        const { microLamports } = parseSetComputeUnitPriceInstruction(ix as Parameters<typeof parseSetComputeUnitPriceInstruction>[0]).data;
        if (microLamports > BigInt(MAX_CU_PRICE_MICROLAMPORTS)) fail("CU_PRICE_TOO_HIGH");
      }
    }
    if (pid === SYSTEM) {
      // Only a SOL transfer from the shopper into the shopper's own wSOL account (Jupiter's wrap step) is allowed.
      // Everything else (CreateAccount, Assign, Allocate, Transfer elsewhere...) fails closed.
      if (!ix.data) fail("SYSTEM_IX_NO_DATA");
      if (identifySystemInstruction(ix.data!) !== SystemInstruction.TransferSol) fail("FORBIDDEN_SYSTEM_IX");
      const t = parseTransferSolInstruction(ix as Parameters<typeof parseTransferSolInstruction>[0]);
      if (t.accounts.source.address !== e.shopper || t.accounts.destination.address !== shopperWsolAta) fail("SYSTEM_TRANSFER_TARGET");
    }
    if (pid === ATA) {
      // Create-ATA accounts: [payer, ata, owner, mint, system, token]. The shopper pays rent, so only for
      // accounts that the shopper or the merchant's USDC account owns.
      const accs = ix.accounts ?? [];
      if (accs[2]?.address !== e.shopper && accs[1]?.address !== e.merchantUsdcAta) fail("ATA_CREATE_TARGET");
    }
    if (pid === TOKEN_PROGRAM_ADDRESS || pid === TOKEN_2022) {
      if (!ix.data) fail("TOKEN_IX_NO_DATA");
      const kind = identifyTokenInstruction(ix.data!);
      if ([
        TokenInstruction.Approve, TokenInstruction.ApproveChecked, TokenInstruction.SetAuthority,
        TokenInstruction.Transfer, TokenInstruction.Burn, TokenInstruction.BurnChecked,
      ].includes(kind)) fail("FORBIDDEN_TOKEN_IX");
      if (kind === TokenInstruction.TransferChecked) {
        // Jupiter moves tokens by CPI inside its own instruction, never with a top-level transfer.
        // So a top-level TransferChecked is only ever ours: classic Token program, to the merchant's USDC account.
        if (pid !== TOKEN_PROGRAM_ADDRESS) fail("TRANSFER_PROGRAM");
        const t = parseTransferCheckedInstruction(ix as Parameters<typeof parseTransferCheckedInstruction>[0]);
        if (t.accounts.destination.address !== e.merchantUsdcAta) fail("TRANSFER_DESTINATION");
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
}
