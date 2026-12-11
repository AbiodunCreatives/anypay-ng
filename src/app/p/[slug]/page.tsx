import { notFound } from "next/navigation";
import { getMerchantBySlug } from "@/lib/merchants/service";
import { MerchantPayPage } from "./MerchantPayPage";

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
      merchantName={merchant.businessName}
      slug={slug}
    />
  );
}

export const runtime = "nodejs";
