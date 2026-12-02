import "server-only";
import { env } from "@/config/env";
import { JUPITER_MAX_BYTES_INITIAL } from "@/config/constants";
import { JupBuildResponseSchema, type JupBuildResponse } from "./schemas";
import { verifyJupiterProgram } from "@/config/programs";

const BASE = "https://api.jup.ag/swap/v2";

// 1 RPS queue (Free tier)
let lastCallAt = 0;
const MIN_INTERVAL_MS = 1010; // slightly over 1 second

async function acquireJupiterSlot(): Promise<void> {
  const now = Date.now();
  const wait = MIN_INTERVAL_MS - (now - lastCallAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();
}

function backoffMs(attempt: number): number {
  return [500, 1000, 2000][Math.min(attempt, 2)] + Math.floor(Math.random() * 200);
}

async function fetchJup(params: Record<string, string>): Promise<unknown> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, backoffMs(attempt - 1)));
    await acquireJupiterSlot();

    const url = new URL(`${BASE}/build`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

    const headers: Record<string, string> = { Accept: "application/json" };
    if (env.JUPITER_API_KEY) headers["x-api-key"] = env.JUPITER_API_KEY;

    let res: Response;
    try {
      res = await fetch(url.toString(), {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      if (attempt === 2) throw e;
      continue;
    }

    if (res.status === 429) {
      const retryAfter = res.headers.get("x-ratelimit-reset");
      const wait = retryAfter ? (parseInt(retryAfter, 10) * 1000 - Date.now()) : backoffMs(attempt);
      await new Promise((r) => setTimeout(r, Math.max(wait, 500)));
      continue;
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as { error?: string };
      if (res.status === 400 && body.error?.includes("No routes found")) {
        throw Object.assign(new Error("NO_ROUTE"), { detail: body.error });
      }
      throw Object.assign(new Error(`JUP_HTTP_${res.status}`), { detail: body.error });
    }

    return res.json();
  }
  throw new Error("JUP_UNAVAILABLE");
}

export type BuildParams = {
  inputMint: string;
  outputMint: string;
  amount: string; // input base units
  taker: string;
  slippageBps: number;
  maxBytes?: number;
};

export async function jupiterBuild(params: BuildParams): Promise<JupBuildResponse> {
  const query: Record<string, string> = {
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amount,
    taker: params.taker,
    slippageBps: String(params.slippageBps),
    wrapAndUnwrapSol: "true",
    maxBytes: String(params.maxBytes ?? JUPITER_MAX_BYTES_INITIAL),
  };

  const data = await fetchJup(query);
  const parsed = JupBuildResponseSchema.parse(data);

  // Verify the Jupiter program address is what we expect
  verifyJupiterProgram(parsed.swapInstruction.programId);

  return parsed;
}
