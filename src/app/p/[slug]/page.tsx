import { notFound } from "next/navigation";
import { getMerchantBySlug } from "@/lib/merchants/service";
import { MerchantPayPage } from "./MerchantPayPage";
import { env } from "@/config/env";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const merchant = await getMerchantBySlug(slug.toLowerCase());
  if (!merchant) return { title: "Not found" };
  return { title: `Pay ${merchant.businessName}` };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const merchant = await getMerchantBySlug(slug.toLowerCase());
  if (!merchant) notFound();
  return (
    <MerchantPayPage
      merchantId={merchant.id}
      merchantName={merchant.businessName}
      slug={slug}
      cluster={env.SOLANA_CLUSTER}
    />
  );
}

export const runtime = "nodejs";
