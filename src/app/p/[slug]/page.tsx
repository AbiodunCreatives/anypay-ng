import { notFound } from "next/navigation";
import { getMerchantBySlug } from "@/lib/merchants/service";
import { isDemoToken, isHostedDemo, merchantSlugToken } from "@/lib/demo/token";
import { MerchantPayPage } from "./MerchantPayPage";
import { env } from "@/config/env";

/** Signed merchant tokens are base64url — case-sensitive — so only normalise pretty slugs. */
function normalizeSlug(raw: string): string {
  return isDemoToken(raw) ? raw : raw.toLowerCase();
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const merchant = await getMerchantBySlug(normalizeSlug(slug));
  if (!merchant) return { title: "Not found" };
  return { title: `Pay ${merchant.businessName}` };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const merchant = await getMerchantBySlug(normalizeSlug(slug));
  if (!merchant) notFound();
  // On the hosted demo there is no merchant KV, so the buyer must post a signed merchant
  // token as the merchantId (the QR/prettiest slug is only resolvable server-side).
  const payMerchantId = isHostedDemo() ? merchantSlugToken(merchant) : merchant.id;
  return (
    <MerchantPayPage
      merchantId={payMerchantId}
      merchantName={merchant.businessName}
      slug={merchant.slug}
      cluster={env.SOLANA_CLUSTER}
    />
  );
}

export const runtime = "nodejs";
