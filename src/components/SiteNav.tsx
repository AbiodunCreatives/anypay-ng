"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import n from "./siteNav.module.css";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/how-it-works", label: "How it works" },
];

/** Floating glass-pill navbar, matching the Hanga Frames header layout. */
export function SiteNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const current = (href: string) => (path === href ? "page" : undefined);
  return (
    <>
      <header className={n.header}>
        <Link href="/" className={n.logo} aria-label="AnyPay home" onClick={() => setOpen(false)}>
          <span className={n.mark}>A</span>AnyPay
        </Link>
        <nav className={n.links} aria-label="Primary">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current(l.href)}>{l.label}</Link>
          ))}
          <Link href="/merchant/signin">Log in</Link>
          <Link href="/merchant/signup" className={n.btnNav}>Get started</Link>
        </nav>
        <button type="button" className={`${n.toggle} ${open ? n.toggleOpen : ""}`} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span /><span /><span />
        </button>
      </header>
      {open && (
        <div className={n.drawer} role="dialog" aria-label="Menu">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current(l.href)} onClick={() => setOpen(false)}>{l.label}</Link>
          ))}
          <Link href="/merchant/signin" onClick={() => setOpen(false)}>Log in</Link>
          <Link href="/merchant/signup" className={n.btnMobile} onClick={() => setOpen(false)}>Get started</Link>
        </div>
      )}
    </>
  );
}
