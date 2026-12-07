import Link from "next/link";
import m from "./merchant.module.css";
import { OnlineBanner } from "../OnlineBanner";
import { Icon, type IconName } from "../Icon";

export type NavKey = "home" | "payments" | "bank" | "settings";
const NAV: { key: NavKey; href: string; icon: IconName; label: string }[] = [
  { key: "home", href: "/merchant", icon: "home", label: "Home" },
  { key: "payments", href: "/merchant/payments", icon: "list", label: "Payments" },
  { key: "bank", href: "/merchant/bank", icon: "bank", label: "Bank" },
  { key: "settings", href: "/merchant/settings", icon: "settings", label: "Settings" },
];

/** Phone-width page frame for the merchant app. `nav` shows the floating pill nav with that tab active. */
export function MerchantFrame({ children, title, back, right, nav, demo }: {
  children: React.ReactNode;
  title?: string;
  back?: string;
  right?: React.ReactNode;
  nav?: NavKey;
  demo?: boolean;
}) {
  return (
    <div className={`${m.frame} ${nav ? "" : m.frameNoNav}`} id="main" tabIndex={-1}>
      {(title || back) && (
        <header className={m.topbar}>
          {back ? <Link href={back} className={m.roundBtn} aria-label="Back"><Icon name="back" /></Link> : <span className={m.roundSpacer} />}
          <h1 className={m.topTitle}>{title}</h1>
          {right ?? <span className={m.roundSpacer} />}
        </header>
      )}
      <OnlineBanner />
      {demo && <DemoBadge />}
      {children}
      {nav && (
        <nav className={m.nav} aria-label="Merchant">
          {NAV.map((n) => (
            <Link key={n.key} href={n.href} className={`${m.navItem} ${n.key === nav ? m.navActive : ""}`}
              aria-label={n.label} aria-current={n.key === nav ? "page" : undefined} title={n.label}>
              <Icon name={n.icon} size={24} />
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

export function DemoBadge({ text = "Demo mode: payouts are simulated" }: { text?: string }) {
  return <span className={m.demo} role="note"><span className={m.demoDot} />{text}</span>;
}
