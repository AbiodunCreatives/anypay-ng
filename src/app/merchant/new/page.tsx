"use client";
import dynamic from "next/dynamic";

// Skip SSR entirely — this page is pure client state. Browser extensions that inject
// attributes onto <body> before hydration cause React 19 to break controlled inputs.
// With ssr:false there is no server HTML to mismatch against.
const MerchantForm = dynamic(() => import("./MerchantForm"), { ssr: false });

export default function MerchantNewPage() {
  return <MerchantForm />;
}
