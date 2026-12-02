/**
 * Unit tests for inspectTx.
 *
 * Strategy: build a minimal valid direct-USDC transaction with buildPaymentTx (no Jupiter),
 * then run inspectTx against it. Mutations of the expectations verify the negative cases.
 *
 * We only need a minimal stub RPC — direct-USDC uses no lookup tables.
 */
import { describe, it, expect, beforeAll } from "vitest";
import {
  address,
  generateKeyPair,
  getAddressFromPublicKey,
  createNoopSigner,
  pipe,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  AccountRole,
  blockhash as toBlockhash,
  type Address,
  type Rpc,
  type SolanaRpcApi,
} from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS, getTransferCheckedInstruction } from "@solana-program/token";
import { getAddMemoInstruction } from "@solana-program/memo";
import { getSetComputeUnitLimitInstruction } from "@solana-program/compute-budget";
import { JUPITER_PROGRAM_ADDRESS } from "@/config/programs";

// ── Constants ──────────────────────────────────────────────────────────────────

const USDC_MINT = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const BLOCKHASH = toBlockhash("11111111111111111111111111111111"); // placeholder, 32 bytes
const LAST_VALID_BH = 350_000_000n;
const USDC_TARGET = 11_002_553n; // ₦15,000 / 1363.32 rounded up
const MEMO_STR = "anypay:testPaymentId123456:testAttemptId12345";

// Minimal stub RPC — only called for lookup-table fetching which direct-USDC never does.
const rpcStub = {
  getAddressLookupTable: () => ({ send: async () => ({ value: null }) }),
  getLatestBlockhash: () => ({
    send: async () => ({
      value: {
        blockhash: "11111111111111111111111111111111" as `${string}`,
        lastValidBlockHeight: 350_000_000n,
      },
    }),
  }),
} as unknown as Rpc<SolanaRpcApi>;

// ── State set up in beforeAll ─────────────────────────────────────────────────

let shopperAddr: Address;
let merchantAddr: Address;
let referenceAddr: Address;
let merchantUsdcAta: Address;
let shopperUsdcAta: Address;

beforeAll(async () => {
  const [shopperKp, merchantKp, referenceKp] = await Promise.all([
    generateKeyPair(),
    generateKeyPair(),
    generateKeyPair(),
  ]);

  shopperAddr = await getAddressFromPublicKey(shopperKp.publicKey);
  merchantAddr = await getAddressFromPublicKey(merchantKp.publicKey);
  referenceAddr = await getAddressFromPublicKey(referenceKp.publicKey);

  [merchantUsdcAta] = await findAssociatedTokenPda({
    owner: merchantAddr,
    mint: USDC_MINT,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  [shopperUsdcAta] = await findAssociatedTokenPda({
    owner: shopperAddr,
    mint: USDC_MINT,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
});

// ── Helpers ────────────────────────────────────────────────────────────────────

async function buildValidTx() {
  const { buildPaymentTx } = await import("@/lib/solana/buildPaymentTx");
  const result = await buildPaymentTx({
    rpc: rpcStub,
    shopper: shopperAddr,
    merchant: merchantAddr,
    usdcMint: USDC_MINT,
    usdcTargetAtomic: USDC_TARGET,
    reference: referenceAddr,
    memo: MEMO_STR,
    build: null, // direct-USDC path
    computeUnitLimit: 50_000,
  });
  return result.tx;
}

async function runInspect(tx: Awaited<ReturnType<typeof buildValidTx>>) {
  const { inspectTx } = await import("@/lib/solana/inspectTx");
  return inspectTx(rpcStub, tx, {
    shopper: shopperAddr,
    merchantUsdcAta,
    usdcMint: USDC_MINT,
    usdcTargetAtomic: USDC_TARGET,
    reference: referenceAddr,
    memo: MEMO_STR,
    jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
    plan: "direct",
  });
}

/** Build a minimal tx manually with specific instructions (without buildPaymentTx). */
async function buildRawTx(
  instructions: Parameters<typeof appendTransactionMessageInstructions>[0],
) {
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(shopperAddr, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(
      { blockhash: BLOCKHASH, lastValidBlockHeight: LAST_VALID_BH },
      m,
    ),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  return compileTransaction(msg);
}

function cuIx() {
  return getSetComputeUnitLimitInstruction({ units: 50_000 });
}

function transferIx() {
  const shopperSigner = createNoopSigner(shopperAddr);
  const transfer = getTransferCheckedInstruction({
    source: shopperUsdcAta,
    mint: USDC_MINT,
    destination: merchantUsdcAta,
    authority: shopperSigner,
    amount: USDC_TARGET,
    decimals: 6,
  });
  return {
    ...transfer,
    accounts: [...transfer.accounts, { address: referenceAddr, role: AccountRole.READONLY }],
  };
}

function memoIx() {
  return getAddMemoInstruction({ memo: MEMO_STR });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe("inspectTx — valid transaction", () => {
  it("passes inspection for a correctly built direct-USDC transaction", async () => {
    const tx = await buildValidTx();
    await expect(runInspect(tx)).resolves.toBeUndefined();
  });
});

describe("inspectTx — negative cases", () => {
  it("fails with UNSAFE_TX when wrong shopper address is in the expect object", async () => {
    const tx = await buildValidTx();
    const { inspectTx } = await import("@/lib/solana/inspectTx");
    const otherKp = await generateKeyPair();
    const otherAddr = await getAddressFromPublicKey(otherKp.publicKey);

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: otherAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when the expected amount is one token unit short", async () => {
    const tx = await buildValidTx();
    const { inspectTx } = await import("@/lib/solana/inspectTx");

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET - 1n, // wrong
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when the expected memo is different", async () => {
    const tx = await buildValidTx();
    const { inspectTx } = await import("@/lib/solana/inspectTx");

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: "anypay:DIFFERENT_PAYMENT:DIFFERENT_ATTEMPT",
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when the expected merchant ATA is wrong", async () => {
    const tx = await buildValidTx();
    const { inspectTx } = await import("@/lib/solana/inspectTx");
    const anotherKp = await generateKeyPair();
    const anotherMerchant = await getAddressFromPublicKey(anotherKp.publicKey);
    const [anotherAta] = await findAssociatedTokenPda({
      owner: anotherMerchant,
      mint: USDC_MINT,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta: anotherAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when the expected reference address is wrong", async () => {
    const tx = await buildValidTx();
    const { inspectTx } = await import("@/lib/solana/inspectTx");
    const wrongRefKp = await generateKeyPair();
    const wrongRef = await getAddressFromPublicKey(wrongRefKp.publicKey);

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: wrongRef,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX on plan=direct when a Jupiter swap instruction is present", async () => {
    // Add a Jupiter program instruction alongside the normal transfer + memo
    const jupIx = {
      programAddress: address(JUPITER_PROGRAM_ADDRESS),
      accounts: [] as [],
      data: new Uint8Array([1, 2, 3]),
    };
    const tx = await buildRawTx([cuIx(), jupIx, transferIx(), memoIx()]);
    const { inspectTx } = await import("@/lib/solana/inspectTx");

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when an unknown program appears in the transaction", async () => {
    const unknownIx = {
      programAddress: address("UnknownProgramXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"),
      accounts: [] as [],
      data: new Uint8Array([1, 2, 3]),
    };
    const tx = await buildRawTx([cuIx(), unknownIx, transferIx(), memoIx()]);
    const { inspectTx } = await import("@/lib/solana/inspectTx");

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when no transfer to the merchant is present", async () => {
    // Only CU limit + memo, no TransferChecked
    const tx = await buildRawTx([cuIx(), memoIx()]);
    const { inspectTx } = await import("@/lib/solana/inspectTx");

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });

  it("fails with UNSAFE_TX when no memo instruction is present", async () => {
    // CU limit + transfer, no memo
    const tx = await buildRawTx([cuIx(), transferIx()]);
    const { inspectTx } = await import("@/lib/solana/inspectTx");

    await expect(
      inspectTx(rpcStub, tx, {
        shopper: shopperAddr,
        merchantUsdcAta,
        usdcMint: USDC_MINT,
        usdcTargetAtomic: USDC_TARGET,
        reference: referenceAddr,
        memo: MEMO_STR,
        jupiterProgram: address(JUPITER_PROGRAM_ADDRESS),
        plan: "direct",
      }),
    ).rejects.toThrow("UNSAFE_TX");
  });
});
