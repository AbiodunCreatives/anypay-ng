export const runtime = "nodejs";
// PAJ supports NGN only for this product. This endpoint exists for API compatibility.
export async function GET() {
  return Response.json({ currencies: ["ngn"] });
}
