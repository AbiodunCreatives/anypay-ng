export const runtime = "nodejs";
import { z } from "zod";
import { createAttempt } from "@/lib/payments/service";
import { errorResponse, hasForeignOrigin, PAYMENT_ID_RE } from "@/lib/security/headers";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

const CreateAttemptSchema = z.object({
  wallet: z.string().min(32).max(44),
  inputMint: z.string().min(32).max(44),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PAYMENT_ID_RE.test(id)) return errorResponse("INVALID_PAYMENT_ID", undefined, 400);

  if (hasForeignOrigin(request)) return errorResponse("FOREIGN_ORIGIN", undefined, 403);
  const ip = getClientIp(request);
  const rl = checkRateLimit(`attempts:${ip}`, 10);
  if (!rl.ok) return errorResponse("RATE_LIMITED", undefined, 429);

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("INVALID_JSON"); }
  const parsed = CreateAttemptSchema.safeParse(body);
  if (!parsed.success) return errorResponse("INVALID_INPUT", parsed.error.message);

  try {
    const result = await createAttempt({ paymentId: id, ...parsed.data });
    return Response.json(result, { status: 201 });
  } catch (e) {
    const code = e instanceof Error ? e.message : "UNKNOWN";
    const statusMap: Record<string, number> = {
      PAYMENT_NOT_FOUND: 404, PAYMENT_EXPIRED: 410, ALREADY_PAID: 409,
      ATTEMPT_IN_FLIGHT: 409, TOKEN_STOP: 422, NOT_ENOUGH_BALANCE: 422,
      NEED_SOL_FOR_FEES: 422, NO_ROUTE: 422, NO_PRICE: 422,
      TOKEN_NOT_IN_WALLET: 422, PRICE_MOVING: 422, SIMULATION_FAILED: 502,
    };
    return errorResponse(code, (e as { stops?: string[] }).stops?.join(","), statusMap[code] ?? 500);
  }
}
