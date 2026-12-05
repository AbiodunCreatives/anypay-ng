"use client";
import { useState } from "react";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame } from "@/components/merchant/MerchantFrame";
import { BankForm } from "@/components/merchant/BankForm";
import { BankLogo } from "@/components/merchant/BankPicker";
import { Icon } from "@/components/Icon";
import { useSummary } from "@/components/merchant/useSummary";

export default function BankPage() {
  const { data, reload } = useSummary(30_000);
  const [changing, setChanging] = useState(false);
  const bank = data?.merchant.bank;
  return (
    <MerchantFrame nav="bank" title="Bank account" demo={data?.demoPayouts}>
      {!data ? <div className={m.empty}><span className={m.spin} style={{ display: "inline-block" }} aria-label="Loading" /></div> : changing || !bank ? (
        <div className={m.card} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div><h2 className={m.h2}>{bank ? "Change your account" : "Add your bank account"}</h2><p className={m.small} style={{ marginTop: 4 }}>We&apos;ll check the new account name before anything changes.</p></div>
          <BankForm submitLabel={bank ? "Yes, save this account" : "Yes, this is my account"} onSaved={() => { setChanging(false); reload(); }} />
          {bank && <button type="button" className={m.textBtn} onClick={() => setChanging(false)}>Cancel</button>}
        </div>
      ) : (
        <>
          <section className={m.bankCard} aria-label="Payout account">
            <div className={m.bankCardTop}>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}><BankLogo name={bank.name} /><span className={m.bankName}>{bank.name}</span></span>
              <span className={m.sp} style={{ background: "#fff" }}><Icon name="check" size={13} strokeWidth={3} />Verified</span>
            </div>
            <div className={m.bankNum}>•••• •••• {bank.last4}</div>
            <div className={m.bankHolder}>Account holder<b>{bank.accountName}</b></div>
          </section>
          <div className={m.note}><Icon name="info" size={18} style={{ flexShrink: 0, marginTop: 1 }} /><span>Naira from every payment is sent here by PAJ Cash. You never hold crypto.</span></div>
          <button type="button" className={m.btnBlack} onClick={() => setChanging(true)}><Icon name="bank" size={20} />Change bank account</button>
          <p className={m.small} style={{ textAlign: "center" }}>Changing your account means verifying the new one again.</p>
        </>
      )}
    </MerchantFrame>
  );
}
