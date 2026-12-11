import Link from "next/link";
import s from "./ui.module.css";

/** Shared page frame: brand header, centred content column and footer. */
export function AppShell({
  children,
  wide = false,
  right,
}: {
  children: React.ReactNode;
  wide?: boolean;
  right?: React.ReactNode;
}) {
  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link href="/" className={s.logo} aria-label="Rempa home">
          <span className={s.logoMark} aria-hidden>R</span>
          Rempa
        </Link>
        {right ?? null}
      </header>
      <main id="main" tabIndex={-1} className={`${s.main} ${wide ? s.mainWide : ""}`}>{children}</main>
      <footer className={s.footer}>
        Shops price in naira · buyers pay with any liquid Solana token · naira lands in the shop&apos;s bank
      </footer>
    </div>
  );
}
