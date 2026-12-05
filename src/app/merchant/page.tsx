"use client";
import Link from "next/link";
import m from "@/components/merchant/merchant.module.css";
import { MerchantFrame, DemoBadge } from "@/components/merchant/MerchantFrame";
import { PaymentList } from "@/components/merchant/PaymentList";
import { Icon } from "@/components/Icon";
import { useSummary } from "@/components/merchant/useSummary";
import { formatNaira } from "@/lib/ui/format";
import { initialsOf } from "@/lib/merchants/contact";

export default function DashboardPage() {
  const { data, error } = useSummary();
  if (!data) {
    return <MerchantFrame nav="home"><div className={m.empty}>{error ? "We couldn't load your payments. Retrying…" : <span className={m.spin} style={{ display: "inline-block" }} aria-label="Loading" />}</div></MerchantFrame>;
  }
  const { merchant, payments } = data;
  const bank = merchant.bank;
  return (
    <MerchantFrame nav="home">
      <header className={m.welcome}>
        <span className={m.avatar} aria-hidden>{initialsOf(merchant.businessName)}</span>
        <div><div className={m.welcomeSmall}>Welcome back</div><div className={m.welcomeName}>{merchant.businessName}</div></div>
      </header>
      {data.demo && <DemoBadge text={data.demoPayouts ? "Demo mode: payouts are simulated" : "Demo mode"} />}

      <section className={m.gradCard} aria-label="Received today">
        <div className={m.gradTop}>
          <span className={m.gradLabel}>Received today</span>
          <span className={m.gradPill}>{data.countToday} payment{data.countToday === 1 ? "" : "s"}</span>
        </div>
        <div>
          <div className={m.bigNum}><small>₦</small>{formatNaira(data.receivedToday).slice(1)}</div>
          {(data.inTransit > 0 || data.needsAttention > 0) && (
            <p className={m.gradSub} style={{ fontWeight: 650 }}>
              {data.inTransit > 0 && <>On its way to your bank: {formatNaira(data.inTransit)}. </>}
              {data.needsAttention > 0 && <>{data.needsAttention} payout{data.needsAttention === 1 ? "" : "s"} need attention.</>}
            </p>
          )}
          <p className={m.gradSub}>{bank ? <>Payouts to {bank.name} ••{bank.last4}</> : "Add a bank account to get paid"}</p>
        </div>
      </section>

      {bank ? (
        <Link href="/merchant/new" className={m.btnBlack}><Icon name="plus" size={22} strokeWidth={2.4} />New payment</Link>
      ) : (
        <Link href="/merchant/onboarding/bank" className={m.btnLime}><Icon name="bank" size={22} />Add your bank to start</Link>
      )}

      <div className={m.sectionHead}>
        <h2 className={m.h2}>Recent payments</h2>
        <Link href="/merchant/payments" className={m.link}>See all</Link>
      </div>
      <PaymentList payments={payments} limit={5} />
    </MerchantFrame>
  );
}
