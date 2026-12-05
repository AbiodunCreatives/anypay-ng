import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

export const metadata: Metadata = {
  title: { default: "AnyPay: accept any crypto, get naira", template: "%s · AnyPay" },
  description: "Merchants price in naira. Shoppers pay with any liquid Solana token. Powered by CoinGecko and Jupiter.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <body suppressHydrationWarning>
        <a href="#main" className="skipLink">Skip to content</a>
        {children}
      </body>
    </html>
  );
}
