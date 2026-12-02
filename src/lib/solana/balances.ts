import "server-only";
import { address, isAddress, type Rpc, type SolanaRpcApi } from "@solana/kit";
import { PROGRAMS, WSOL_MINT, FEE_RESERVE_LAMPORTS } from "@/config/constants";

export type RpcTokenAccount = {
  mint: string;
  owner: string;
  amountAtomic: bigint;
  decimals: number;
};

/**
 * Returns SOL balance in lamports from the RPC.
 */
export async function getSolBalance(
  rpc: Rpc<SolanaRpcApi>,
  wallet: string,
): Promise<bigint> {
  const { value } = await rpc.getBalance(address(wallet), { commitment: "confirmed" }).send();
  return value;
}

/**
 * Returns all SPL token accounts for a wallet (both Token and Token-2022 programs).
 * Sums per mint in case the wallet has multiple accounts for the same mint.
 */
export async function getTokenAccounts(
  rpc: Rpc<SolanaRpcApi>,
  wallet: string,
): Promise<RpcTokenAccount[]> {
  const programs = [PROGRAMS.TOKEN, PROGRAMS.TOKEN_2022] as const;
  const byMint = new Map<string, RpcTokenAccount>();

  await Promise.all(programs.map(async (programId) => {
    const { value } = await rpc.getTokenAccountsByOwner(
      address(wallet),
      { programId: address(programId) },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ).send();

    for (const acct of value) {
      const info = (acct.account.data as { parsed?: { info?: {
        mint?: string; owner?: string;
        tokenAmount?: { amount?: string; decimals?: number };
      } } })?.parsed?.info;
      if (!info?.mint || !info?.tokenAmount) continue;
      const mint = info.mint;
      const amount = BigInt(info.tokenAmount.amount ?? "0");
      const decimals = info.tokenAmount.decimals ?? 0;
      const existing = byMint.get(mint);
      if (existing) {
        byMint.set(mint, { ...existing, amountAtomic: existing.amountAtomic + amount });
      } else {
        byMint.set(mint, { mint, owner: wallet, amountAtomic: amount, decimals });
      }
    }
  }));

  return Array.from(byMint.values());
}

/**
 * Spendable SOL lamports (balance minus fee reserve).
 */
export function spendableSol(lamports: bigint): bigint {
  return lamports > FEE_RESERVE_LAMPORTS ? lamports - FEE_RESERVE_LAMPORTS : 0n;
}

/**
 * Validates a Solana address string. Throws if invalid.
 */
export function validateWalletAddress(addr: string): void {
  if (!isAddress(addr)) {
    throw Object.assign(new Error("INVALID_WALLET_ADDRESS"), { address: addr });
  }
}

/**
 * Builds the wSOL ATA address for a wallet (used as the SOL spendable amount reference).
 */
export function wsolMint(): string {
  return WSOL_MINT;
}
