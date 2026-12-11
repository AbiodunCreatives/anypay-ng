/**
 * Test-only fake of the PAJ Cash v2 API (https://api.paj.cash/pub/v2), served through MSW.
 * Behaviour is controlled through `pajState`; every offramp order request is recorded.
 */
import { http, HttpResponse } from "msw";

export const PAJ_BASE = "https://api.paj.cash/pub/v2";
/** Address PAJ "lends" to offramp orders in these tests. */
export const PAJ_ORDER_ADDRESS = "4KSLE7EU1P7PQ8Rc4hdb2ZKq2JmWHD8UXJp7guEdyT9j";
/** Permanent bank-account address returned by POST /bank-account. */
export const PAJ_BANK_ADDRESS = "11111111111111111111111111111112";

export const pajState = {
  orders: [] as { body: Record<string, unknown> }[],
  /** Tokens PAJ quotes for the order (UI units), or undefined to omit `amount`. */
  orderAmount: undefined as number | undefined,
  orderAddress: PAJ_ORDER_ADDRESS,
  orderFails: false,
  statusById: {} as Record<string, string>,
};

export function resetPaj() {
  pajState.orders = [];
  pajState.orderAmount = undefined;
  pajState.orderAddress = PAJ_ORDER_ADDRESS;
  pajState.orderFails = false;
  pajState.statusById = {};
}

const BANKS = [
  { id: "b1", code: "058", name: "Guaranty Trust Bank", country: "NG" },
  { id: "b2", code: "044", name: "Access Bank", country: "NG" },
];

const authed = (req: Request) => req.headers.get("x-api-key") === process.env.PAJ_API_KEY;

export const pajHandlers = [
  http.get(`${PAJ_BASE}/bank`, ({ request }) => authed(request) ? HttpResponse.json(BANKS) : new HttpResponse(null, { status: 401 })),
  http.post(`${PAJ_BASE}/bank-account`, async ({ request }) => {
    if (!authed(request)) return new HttpResponse(null, { status: 401 });
    const body = await request.json() as { bankCode: string; accountNumber: string };
    if (!BANKS.some((b) => b.code === body.bankCode)) return HttpResponse.json({ message: "Unknown bank" }, { status: 404 });
    if (body.accountNumber.endsWith("0000")) return HttpResponse.json({ message: "Account not found" }, { status: 400 });
    if (body.accountNumber.endsWith("9999")) return HttpResponse.json({ message: "Provider down" }, { status: 502 });
    return HttpResponse.json({ id: "ba1", accountName: "ADEBAYO GADGETS LTD", accountNumber: body.accountNumber, bank: "GTBank", address: PAJ_BANK_ADDRESS }, { status: 201 });
  }),
  http.post(`${PAJ_BASE}/offramp`, async ({ request }) => {
    if (!authed(request)) return new HttpResponse(null, { status: 401 });
    const body = await request.json() as Record<string, unknown>;
    pajState.orders.push({ body });
    if (pajState.orderFails) return HttpResponse.json({ message: "boom" }, { status: 500 });
    const id = `ord_${pajState.orders.length}`;
    return HttpResponse.json({
      id, address: pajState.orderAddress, mint: body.mint, currency: "NGN", fiatAmount: body.fiatAmount,
      ...(pajState.orderAmount !== undefined ? { amount: pajState.orderAmount } : {}),
      rate: 1500, fee: 0, status: "INIT", referenceId: body.referenceId,
    }, { status: 201 });
  }),
  http.get(`${PAJ_BASE}/transaction/:id`, ({ request, params }) => {
    if (!authed(request)) return new HttpResponse(null, { status: 401 });
    const id = String(params.id);
    return HttpResponse.json({ id, status: pajState.statusById[id] ?? "INIT" });
  }),
];
