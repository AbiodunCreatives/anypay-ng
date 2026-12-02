import "server-only";
import { createSolanaRpc, type Rpc, type SolanaRpcApi } from "@solana/kit";
import { env } from "@/config/env";

let _rpc: Rpc<SolanaRpcApi> | null = null;

export function getRpc(): Rpc<SolanaRpcApi> {
  if (!_rpc) {
    _rpc = createSolanaRpc(env.SOLANA_RPC_URL);
  }
  return _rpc;
}
