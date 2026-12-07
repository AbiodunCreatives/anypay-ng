/** Creates a payment link for the signed-in merchant. Pure over `fetchImpl` so it is unit-testable. */
export type CreateResult = { ok: true; id: string } | { ok: false; code: string; unauthorized?: boolean };

export async function createPaymentRequest(
  input: { amount: string; note?: string; idempotencyKey: string },
  fetchImpl: typeof fetch = fetch,
): Promise<CreateResult> {
  try {
    const res = await fetchImpl("/api/payments", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": input.idempotencyKey },
      body: JSON.stringify({ fiatAmount: input.amount, fiatCurrency: "ngn", note: input.note || undefined }),
    });
    const data = (await res.json().catch(() => ({}))) as { payment?: { id: string }; error?: { code: string } };
    if (res.status === 401) return { ok: false, code: "UNAUTHORIZED", unauthorized: true };
    if (!res.ok || !data.payment) return { ok: false, code: data.error?.code ?? "INTERNAL" };
    return { ok: true, id: data.payment.id };
  } catch {
    return { ok: false, code: "NETWORK" };
  }
}
