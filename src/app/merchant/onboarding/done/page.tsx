"use client";
import Link from "next/link";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { Icon } from "@/components/Icon";
import { Confetti } from "@/components/merchant/Confetti";
import { useSummary } from "@/components/merchant/useSummary";

export default function OnboardingDonePage() {
  const { data } = useSummary(60_000);
  const bank = data?.merchant.bank;
  return (
    <MerchantFrame demo={data?.demoPayouts}>
      <div className={m.stepper} aria-label="Step 3 of 3"><span className={`${m.stepperBar} ${m.stepperOn}`} /><span className={`${m.stepperBar} ${m.stepperOn}`} /><span className={`${m.stepperBar} ${m.stepperOn}`} /></div>
      <div className={m.success} style={{ marginTop: 6 }}>
        <Confetti />
        <div className={m.badge3d}><Icon name="check" size={46} strokeWidth={3} /></div>
        <h1 className={m.successTitle}>You&apos;re all set{data ? `, ${data.merchant.businessName}` : ""}</h1>
        <p className={m.sub} style={{ marginTop: 8 }}>Create a payment, show the QR, and get paid in naira.</p>
        {bank && <p className={m.bankChip} style={{ marginTop: 18 }}><Icon name="bank" size={18} />{bank.name} ••{bank.last4}</p>}
      </div>
      <Link href="/merchant" className={m.btnBlack}>Go to dashboard</Link>
    </MerchantFrame>
  );
}
