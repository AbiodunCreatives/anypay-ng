import Link from "next/link";
import s from "./ui.module.css";
import { NetworkBanner } from "./NetworkBanner";

/** Shared page frame: brand header, optional network pill, centred content column and footer. */
export function AppShell({
  children,
  cluster,
  wide = false,
  right,
}: {
  children: React.ReactNode;
  cluster?: string;
  wide?: boolean;
  right?: React.ReactNode;
}) {
  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link href="/" className={s.logo} aria-label="AnyPay home">
          <span className={s.logoMark} aria-hidden>A</span>
          AnyPay
        </Link>
        {right ?? (cluster ? <NetworkBanner cluster={cluster} /> : null)}
      </header>
      <main id="main" tabIndex={-1} className={`${s.main} ${wide ? s.mainWide : ""}`}>{children}</main>
      <footer className={s.footer}>
        Shops price in naira · buyers pay with any liquid Solana token · naira lands in the shop&apos;s bank
      </footer>
    </div>
  );
}
