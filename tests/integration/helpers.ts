/**
 * Shared harness for integration tests (smoke-tests.md §A.2).
 * - Fake Solana RPC (no network): every method the services call is a controllable vi.fn().
 * - MSW intercepts CoinGecko + Jupiter (fixtures in tests/fixtures).
 * - Service functions and route handlers are called directly with the in-memory store.
 * No live API, no real key, no private key outside the test process (keypairs are generated at runtime).
 */
import { vi } from "vitest";
import { http, HttpResponse } from "msw";
import {
  generateKeyPair, getAddressFromPublicKey, getBase64Encoder, getBase64EncodedWireTransaction,
  getTransactionDecoder, getCompiledTransactionMessageDecoder, partiallySignTransaction, type Address,
} from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import tokensMultiSolUsdc from "../fixtures/coingecko/tokens-multi-sol-usdc.json";
import tokensMultiSoracat from "../fixtures/coingecko/tokens-multi-soracat.json";
import tokenPriceSol from "../fixtures/coingecko/token-price-sol.json";

export const SOL = "So11111111111111111111111111111111111111112";
/** The merchant wallet set by tests/setup.ts — the fake RPC keys its native balance off this address. */
export const MERCHANT_WALLET_ADDR = process.env.MERCHANT_WALLET ?? "11111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SORACAT = "2g4LS3y2myPe6vj9wTvoBE1wKqxvhnZPoZA9QU9upump";
export const THIN = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
export const UNPRICED = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
export const ADMIN = "test-admin-token-secret";
export const CG_BASE = "https://pro-api.coingecko.com/api/v3";

export type FakeTokenAccount = { mint: string; amount: bigint; decimals: number };

export const rpcState = {
  solLamports: 2_000_000_000n,
  tokens: [] as FakeTokenAccount[],
  merchantAtaExists: true,
  merchantBalance: 5_000_000n,
  /** Devnet direct-SOL: the merchant's native balance and its simulated change. */
  merchantSolLamports: 500_000_000n,
  simSolDelta: 0n,
  simDelta: 0n, // set per test to the payment's usdcTargetAtomic
  simErr: null as unknown,
  sigStatus: null as null | { err: unknown; confirmationStatus: string },
  blockHeight: 1_000n,
  tx: null as unknown,
  /** Signatures by reference address, newest first (what getSignaturesForAddress returns). */
  refSigs: {} as Record<string, { signature: string; err: unknown; confirmationStatus: string }[]>,
  /** Transactions by signature for getTransaction; falls back to `tx`. */
  txBySig: {} as Record<string, unknown>,
  mintDecimals: 6 as number | null,
};

export const sendSpy = vi.fn(async () => "sentSig");
export const simSpy = vi.fn();
export const sigsSpy = vi.fn();

export function resetRpc() {
  Object.assign(rpcState, {
    solLamports: 2_000_000_000n, tokens: [], merchantAtaExists: true, merchantBalance: 5_000_000n,
    merchantSolLamports: 500_000_000n, simSolDelta: 0n,
    simDelta: 0n, simErr: null, sigStatus: null, blockHeight: 1_000n, tx: null, refSigs: {}, txBySig: {}, mintDecimals: 6,
  });
  sigsSpy.mockClear();
  sendSpy.mockClear();
  simSpy.mockClear();
}

const r = <T>(fn: (...a: never[]) => T | Promise<T>) => (...a: never[]) => ({ send: async () => fn(...a) });

function tokenAccountBase64(amount: bigint): string {
  const b = Buffer.alloc(165);
  b.writeBigUInt64LE(amount, 64);
  b[108] = 1; // Initialized
  return b.toString("base64");
}

export const fakeRpc = {
  getAccountInfo: r(() => ({ value: rpcState.merchantAtaExists ? { lamports: 1n } : null })),
  getBalance: r(() => ({ value: rpcState.solLamports })),
  getTokenAccountsByOwner: r((_owner: unknown, filter: { programId: string }) => ({
    value: filter.programId === TOKEN_PROGRAM_ADDRESS
      ? rpcState.tokens.map((t) => ({
          account: { data: { parsed: { info: { mint: t.mint, tokenAmount: { amount: t.amount.toString(), decimals: t.decimals } } } } },
        }))
      : [],
  })),
  getTokenAccountBalance: r(() => ({ value: { amount: rpcState.merchantBalance.toString() } })),
  simulateTransaction: r((wire: string, opts: { sigVerify: boolean }) => {
    simSpy(wire, opts);
    // Native lamport balances for the direct-SOL path: decode the message, hand the merchant
    // its simulated delta. (The USDC path reads the token account data below.)
    let preBalances: bigint[] | null = null;
    let postBalances: bigint[] | null = null;
    try {
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
      const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
      preBalances = msg.staticAccounts.map((a: string) => (a === MERCHANT_WALLET_ADDR ? rpcState.merchantSolLamports : 1_000_000_000n));
      postBalances = msg.staticAccounts.map((a: string) => (a === MERCHANT_WALLET_ADDR ? rpcState.merchantSolLamports + rpcState.simSolDelta : 1_000_000_000n));
    } catch { /* undecodable: leave null */ }
    return {
      value: {
        err: rpcState.simErr, logs: [], unitsConsumed: 120_000n, preBalances, postBalances,
        accounts: [{ data: [tokenAccountBase64(rpcState.merchantBalance + rpcState.simDelta), "base64"] }],
      },
    };
  }),
  sendTransaction: (...a: unknown[]) => ({ send: async () => sendSpy(...(a as [])) }),
  getSignatureStatuses: r(() => ({ value: [rpcState.sigStatus] })),
  getBlockHeight: r(() => rpcState.blockHeight),
  getTransaction: r((sig: string) => rpcState.txBySig[sig] ?? rpcState.tx),
  getSignaturesForAddress: r((addr: string) => { sigsSpy(addr); return rpcState.refSigs[addr] ?? []; }),
  getTokenSupply: r(() => {
    if (rpcState.mintDecimals === null) throw new Error("not a mint");
    return { value: { decimals: rpcState.mintDecimals, amount: "1", uiAmountString: "1" } };
  }),
  getLatestBlockhash: r(() => ({ value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 350_000_000n } })),
  getAddressLookupTable: r(() => ({ value: null })),
};

/** Fresh random shopper keypair (runtime only). */
export async function newShopper() {
  const kp = await generateKeyPair();
  const addr = await getAddressFromPublicKey(kp.publicKey);
  return { kp, addr: addr as string };
}

/** Sign the unsigned tx returned by createAttempt with the shopper key; optionally mutate the message first. */
export async function signAttemptTx(
  txB64: string, kp: CryptoKeyPair, tamper?: (bytes: Uint8Array) => Uint8Array,
): Promise<string> {
  const decoded = getTransactionDecoder().decode(getBase64Encoder().encode(txB64));
  const base = tamper
    ? { ...decoded, messageBytes: tamper(new Uint8Array(decoded.messageBytes)) as unknown as typeof decoded.messageBytes }
    : decoded;
  const signed = await partiallySignTransaction([kp], base);
  return getBase64EncodedWireTransaction(signed);
}

export async function merchantAta(owner: string): Promise<Address> {
  const [ata] = await findAssociatedTokenPda({ owner: owner as Address, mint: USDC as Address, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  return ata;
}

/** CoinGecko handlers for SOL, USDC and SORACAT (tokens/multi, filtered by the requested addresses). */
export const cgMultiAll = http.get(`${CG_BASE}/onchain/networks/solana/tokens/multi/:addresses`, ({ params }) => {
  const wanted = String(params.addresses).split(",");
  // Synthetic thin token: priced and recently traded, but only $800 of pool reserve.
  const base = tokensMultiSoracat.data[0];
  const thin = {
    ...base,
    id: `solana_${THIN}`,
    attributes: {
      ...base.attributes, address: THIN, name: "Thin Coin", symbol: "THINCOIN", price_usd: "0.5",
      total_reserve_in_usd: "800", last_trade_timestamp: String(Math.floor(Date.now() / 1000) - 30),
      launchpad_details: undefined,
    },
  };
  const all = [...tokensMultiSolUsdc.data, ...tokensMultiSoracat.data, thin];
  return HttpResponse.json({ data: all.filter((t) => wanted.includes(t.attributes.address)), included: [] });
});
export const cgPriceAll = http.get(`${CG_BASE}/onchain/simple/networks/solana/token_price/:addresses`, ({ params }) => {
  const wanted = String(params.addresses).split(",");
  const prices = tokenPriceSol.data.attributes.token_prices as Record<string, string>;
  const pick = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => wanted.includes(k)));
  return HttpResponse.json({
    data: { ...tokenPriceSol.data, attributes: {
      ...tokenPriceSol.data.attributes,
      token_prices: pick(prices),
      h24_volume_usd: pick(tokenPriceSol.data.attributes.h24_volume_usd as Record<string, string>),
      total_reserve_in_usd: pick(tokenPriceSol.data.attributes.total_reserve_in_usd as Record<string, string>),
    } },
  });
});

let ipCounter = 0;
/** Unique client IP per request so the per-IP rate limiter never interferes with a test. */
export const freshIp = () => `10.1.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

export function jsonReq(url: string, body: unknown, headers: Record<string, string> = {}, method = "POST") {
  return new Request(url, {
    method, body: JSON.stringify(body),
    headers: { "content-type": "application/json", "x-forwarded-for": freshIp(), ...headers },
  });
}
// Route handlers type their params precisely; the tests pass the same shape they build.
export const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });
