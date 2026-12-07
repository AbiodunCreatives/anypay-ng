"use client";
import { useRouter } from "next/navigation";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { BankForm } from "@/components/merchant/BankForm";

export default function OnboardingBankPage() {
  const router = useRouter();
  return (
    <MerchantFrame>
      <div className={m.stepper} aria-label="Step 2 of 3"><span className={`${m.stepperBar} ${m.stepperOn}`} /><span className={`${m.stepperBar} ${m.stepperOn}`} /><span className={m.stepperBar} /></div>
      <div>
        <p className={m.small}>Step 2 of 3</p>
        <h1 className={m.h1} style={{ marginTop: 6 }}>Add your bank account</h1>
        <p className={m.sub} style={{ marginTop: 10 }}>This is where your naira lands every time a customer pays.</p>
      </div>
      <div className={m.card}><BankForm onSaved={() => router.replace("/merchant/onboarding/done")} /></div>
    </MerchantFrame>
  );
}
