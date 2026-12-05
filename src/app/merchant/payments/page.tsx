"use client";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { PaymentList } from "@/components/merchant/PaymentList";
import { useSummary } from "@/components/merchant/useSummary";

export default function PaymentsPage() {
  const { data } = useSummary();
  return (
    <MerchantFrame nav="payments" title="Payments" demo={data?.demoPayouts}>
      {data ? <PaymentList payments={data.payments} /> : <div className={m.empty}><span className={m.spin} style={{ display: "inline-block" }} aria-label="Loading" /></div>}
    </MerchantFrame>
  );
}
