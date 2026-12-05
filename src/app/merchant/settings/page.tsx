"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { Icon } from "@/components/Icon";
import { useSummary } from "@/components/merchant/useSummary";
import { initialsOf } from "@/lib/merchants/contact";

export default function SettingsPage() {
  const router = useRouter();
  const { data } = useSummary(60_000);
  async function signOut() {
    await fetch("/api/merchant/logout", { method: "POST" });
    router.replace("/");
  }
  return (
    <MerchantFrame nav="settings" title="Settings" demo={data?.demoPayouts}>
      {data && (
        <>
          <div className={m.welcome}>
            <span className={m.avatar} aria-hidden>{initialsOf(data.merchant.businessName)}</span>
            <div><div className={m.welcomeName}>{data.merchant.businessName}</div><div className={m.welcomeSmall}>{data.merchant.contact}</div></div>
          </div>
          <div className={m.card} style={{ padding: "6px 18px" }}>
            <div className={m.setRow}><span className={m.setK}>Payout bank</span><span className={m.setV}>{data.merchant.bank ? `${data.merchant.bank.name} ••${data.merchant.bank.last4}` : "Not set"}</span></div>
            <div className={m.setRow}><span className={m.setK}>Payouts</span><span className={m.setV}>{data.demoPayouts ? "Demo (simulated)" : "PAJ Cash"}</span></div>
            <div className={m.setRow}><span className={m.setK}>Sign-in</span><span className={m.setV}>{data.demo ? "Demo code" : "Code"}</span></div>
            <Link href="/merchant/bank" className={m.setRow}><span className={m.setK}>Change bank account</span><Icon name="chevron" size={18} /></Link>
          </div>
          <button type="button" className={m.btnWhite} onClick={signOut}><Icon name="logout" size={20} />Sign out</button>
        </>
      )}
    </MerchantFrame>
  );
}
