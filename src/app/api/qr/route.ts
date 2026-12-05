import QRCode from "qrcode";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  if (!url) return NextResponse.json({ error: "missing url" }, { status: 400 });
  if (url.length > 300) return NextResponse.json({ error: "url_too_long" }, { status: 400 });
  if (!checkRateLimit(`qr:${getClientIp(req)}`, 60).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });

  try {
    const buffer = await QRCode.toBuffer(url, { width: 240, margin: 2, type: "png" });
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "qr_failed" }, { status: 500 });
  }
}
