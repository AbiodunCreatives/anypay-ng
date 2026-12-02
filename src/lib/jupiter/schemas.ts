import { z } from "zod";

const JupIxSchema = z.object({
  programId: z.string(),
  accounts: z.array(z.object({
    pubkey: z.string(),
    isSigner: z.boolean(),
    isWritable: z.boolean(),
  })),
  data: z.string(), // base64
});

export const JupBuildResponseSchema = z.object({
  inputMint: z.string(),
  outputMint: z.string(),
  inAmount: z.string(),
  outAmount: z.string(),
  otherAmountThreshold: z.string(),
  swapMode: z.string(),
  slippageBps: z.number(),
  priceImpactPct: z.string(),
  routePlan: z.array(z.any()),
  computeBudgetInstructions: z.array(JupIxSchema),
  setupInstructions: z.array(JupIxSchema),
  swapInstruction: JupIxSchema,
  cleanupInstruction: JupIxSchema.nullable(),
  otherInstructions: z.array(JupIxSchema),
  tipInstruction: JupIxSchema.nullable(),
  addressesByLookupTableAddress: z.record(z.string(), z.array(z.string())).nullable(),
  blockhashWithMetadata: z.object({
    blockhash: z.array(z.number()),
    lastValidBlockHeight: z.number(),
  }),
  transactionVersion: z.string().optional(),
});

export type JupBuildResponse = z.infer<typeof JupBuildResponseSchema>;
export type JupIx = z.infer<typeof JupIxSchema>;
