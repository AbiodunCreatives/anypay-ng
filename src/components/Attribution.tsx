import s from "./ui.module.css";

/** Required on every screen that shows a CoinGecko-derived figure. */
export function Attribution({ className }: { className?: string }) {
  return (
    <p className={`${s.attribution} ${className ?? ""}`}>
      <a
        href="https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral"
        target="_blank"
        rel="noopener noreferrer"
      >
        Data by CoinGecko API
      </a>
    </p>
  );
}
