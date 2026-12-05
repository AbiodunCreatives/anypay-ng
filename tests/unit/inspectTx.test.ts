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
import {
  findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS, getTransferCheckedInstruction,
  getTransferInstruction, getBurnInstruction, getCreateAssociatedTokenIdempotentInstruction,
  getApproveInstruction, getApproveCheckedInstruction, getSetAuthorityInstruction, getCloseAccountInstruction, AuthorityType,
} from "@solana-program/token";
import { getAddMemoInstruction } from "@solana-program/memo";
import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from "@solana-program/compute-budget";
import { getTransferSolInstruction, getCreateAccountInstruction, getAssignInstruction } from "@solana-program/system";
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

describe("inspectTx — injected / hostile instructions (HANDOFF Phase 10)", () => {
  const why = async (p: Promise<unknown>) => {
    try { await p; } catch (e) { return (e as Error & { why?: string }).message + ":" + (e as { why?: string }).why; }
    return "RESOLVED";
  };

  it("rejects an injected Approve (delegate takeover of the shopper's token account)", async () => {
    const delegate = referenceAddr;
    const approve = getApproveInstruction({
      source: shopperUsdcAta, delegate, owner: createNoopSigner(shopperAddr), amount: 1_000_000_000n,
    });
    const tx = await buildRawTx([cuIx(), approve, transferIx(), memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:FORBIDDEN_TOKEN_IX");
  });

  it("rejects an injected ApproveChecked", async () => {
    const approve = getApproveCheckedInstruction({
      source: shopperUsdcAta, mint: USDC_MINT, delegate: referenceAddr, owner: createNoopSigner(shopperAddr),
      amount: 1n, decimals: 6,
    });
    const tx = await buildRawTx([cuIx(), approve, transferIx(), memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:FORBIDDEN_TOKEN_IX");
  });

  it("rejects an injected SetAuthority (ownership change of the token account)", async () => {
    const setAuth = getSetAuthorityInstruction({
      owned: shopperUsdcAta, owner: createNoopSigner(shopperAddr),
      authorityType: AuthorityType.AccountOwner, newAuthority: merchantAddr,
    });
    const tx = await buildRawTx([cuIx(), setAuth, transferIx(), memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:FORBIDDEN_TOKEN_IX");
  });

  it("rejects CloseAccount that sends the reclaimed rent to a non-shopper address", async () => {
    const close = getCloseAccountInstruction({
      account: shopperUsdcAta, destination: merchantAddr, owner: createNoopSigner(shopperAddr),
    });
    const tx = await buildRawTx([cuIx(), transferIx(), close, memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:CLOSE_ACCOUNT_TARGET");
  });

  it("accepts CloseAccount whose destination and owner are both the shopper (wSOL unwrap)", async () => {
    const close = getCloseAccountInstruction({
      account: shopperUsdcAta, destination: shopperAddr, owner: createNoopSigner(shopperAddr),
    });
    const tx = await buildRawTx([cuIx(), transferIx(), close, memoIx()]);
    await expect(runInspect(tx)).resolves.toBeUndefined();
  });

  it("rejects a transaction with two signers", async () => {
    const extraSigner = createNoopSigner(referenceAddr);
    const transfer = getTransferCheckedInstruction({
      source: shopperUsdcAta, mint: USDC_MINT, destination: merchantUsdcAta,
      authority: createNoopSigner(shopperAddr), amount: USDC_TARGET, decimals: 6,
    });
    const ix = {
      ...transfer,
      accounts: [...transfer.accounts, { address: referenceAddr, role: AccountRole.READONLY_SIGNER, signer: extraSigner }],
    };
    const tx = await buildRawTx([cuIx(), ix, memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:SIGNERS");
  });

  it("rejects a transfer with the wrong decimals (9 instead of 6)", async () => {
    const transfer = getTransferCheckedInstruction({
      source: shopperUsdcAta, mint: USDC_MINT, destination: merchantUsdcAta,
      authority: createNoopSigner(shopperAddr), amount: USDC_TARGET, decimals: 9,
    });
    const ix = { ...transfer, accounts: [...transfer.accounts, { address: referenceAddr, role: AccountRole.READONLY }] };
    const tx = await buildRawTx([cuIx(), ix, memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:TRANSFER_DECIMALS");
  });

  it("rejects a transfer of the wrong mint to the merchant account", async () => {
    const fakeMint = referenceAddr;
    const transfer = getTransferCheckedInstruction({
      source: shopperUsdcAta, mint: fakeMint, destination: merchantUsdcAta,
      authority: createNoopSigner(shopperAddr), amount: USDC_TARGET, decimals: 6,
    });
    const ix = { ...transfer, accounts: [...transfer.accounts, { address: referenceAddr, role: AccountRole.READONLY }] };
    const tx = await buildRawTx([cuIx(), ix, memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:TRANSFER_MINT");
  });

  it("rejects two merchant transfers (double charge)", async () => {
    const tx = await buildRawTx([cuIx(), transferIx(), transferIx(), memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:MERCHANT_TRANSFERS:2");
  });

  it("rejects a fee payer that is not the shopper", async () => {
    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(merchantAddr, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: BLOCKHASH, lastValidBlockHeight: LAST_VALID_BH }, m),
      (m) => appendTransactionMessageInstructions([cuIx(), transferIx(), memoIx()], m),
    );
    expect(await why(runInspect(compileTransaction(msg)))).toBe("UNSAFE_TX:FEE_PAYER");
  });

  // ── System program / CU price / top-level token moves (audit S-1..S-4) ──────
  it("accepts the SOL wrap step: shopper → shopper's own wSOL account", async () => {
    const [wsolAta] = await findAssociatedTokenPda({
      owner: shopperAddr, mint: address("So11111111111111111111111111111111111111112"), tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    const wrap = getTransferSolInstruction({ source: createNoopSigner(shopperAddr), destination: wsolAta, amount: 1_000_000n });
    const tx = await buildRawTx([cuIx(), wrap, transferIx(), memoIx()]);
    await expect(runInspect(tx)).resolves.toBeUndefined();
  });

  it("rejects a SOL transfer from the shopper to anyone else", async () => {
    const drain = getTransferSolInstruction({ source: createNoopSigner(shopperAddr), destination: merchantAddr, amount: 1_000_000n });
    const tx = await buildRawTx([cuIx(), drain, transferIx(), memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:SYSTEM_TRANSFER_TARGET");
  });

  it("rejects System CreateAccount and Assign", async () => {
    const create = getCreateAccountInstruction({
      payer: createNoopSigner(shopperAddr), newAccount: createNoopSigner(referenceAddr),
      lamports: 1n, space: 0n, programAddress: merchantAddr,
    });
    // CreateAccount needs a second signer, which the SIGNERS rule already rejects; either way it never passes.
    expect(await why(runInspect(await buildRawTx([cuIx(), create, transferIx(), memoIx()])))).toMatch(/^UNSAFE_TX:(SIGNERS|FORBIDDEN_SYSTEM_IX)$/);
    const assign = getAssignInstruction({ account: createNoopSigner(shopperAddr), programAddress: merchantAddr });
    expect(await why(runInspect(await buildRawTx([cuIx(), assign, transferIx(), memoIx()])))).toBe("UNSAFE_TX:FORBIDDEN_SYSTEM_IX");
  });

  it("rejects a compute-unit price above the cap", async () => {
    const price = getSetComputeUnitPriceInstruction({ microLamports: 50_000_000n });
    const tx = await buildRawTx([cuIx(), price, transferIx(), memoIx()]);
    expect(await why(runInspect(tx))).toBe("UNSAFE_TX:CU_PRICE_TOO_HIGH");
  });

  it("accepts a compute-unit price within the cap", async () => {
    const price = getSetComputeUnitPriceInstruction({ microLamports: 100_000n });
    await expect(runInspect(await buildRawTx([cuIx(), price, transferIx(), memoIx()]))).resolves.toBeUndefined();
  });

  it("rejects a top-level plain Token Transfer and Burn", async () => {
    const plain = getTransferInstruction({ source: shopperUsdcAta, destination: merchantUsdcAta, authority: createNoopSigner(shopperAddr), amount: 1n });
    expect(await why(runInspect(await buildRawTx([cuIx(), plain, transferIx(), memoIx()])))).toBe("UNSAFE_TX:FORBIDDEN_TOKEN_IX");
    const burn = getBurnInstruction({ account: shopperUsdcAta, mint: USDC_MINT, authority: createNoopSigner(shopperAddr), amount: 1n });
    expect(await why(runInspect(await buildRawTx([cuIx(), burn, transferIx(), memoIx()])))).toBe("UNSAFE_TX:FORBIDDEN_TOKEN_IX");
  });

  it("rejects a top-level TransferChecked to a non-merchant account", async () => {
    const steal = getTransferCheckedInstruction({
      source: shopperUsdcAta, mint: USDC_MINT, destination: referenceAddr,
      authority: createNoopSigner(shopperAddr), amount: 5n, decimals: 6,
    });
    expect(await why(runInspect(await buildRawTx([cuIx(), steal, transferIx(), memoIx()])))).toBe("UNSAFE_TX:TRANSFER_DESTINATION");
  });

  it("rejects creating an ATA for a stranger (rent drain)", async () => {
    const create = getCreateAssociatedTokenIdempotentInstruction({
      payer: createNoopSigner(shopperAddr), ata: referenceAddr, owner: merchantAddr, mint: USDC_MINT,
    });
    expect(await why(runInspect(await buildRawTx([cuIx(), create, transferIx(), memoIx()])))).toBe("UNSAFE_TX:ATA_CREATE_TARGET");
  });
});
