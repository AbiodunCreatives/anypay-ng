import s from "./ui.module.css";

/** Small pill telling the shopper which Solana network this checkout uses. */
export function NetworkBanner({ cluster }: { cluster: string }) {
  // Mainnet shows nothing: an amber "real funds" pill reads as a warning to first-time buyers.
  if (cluster === "mainnet") return null;
  return (
    <span className={`${s.pill} ${s.pillDevnet}`} title="Test funds only. Nothing real is charged.">
      <span className={s.pillDot} aria-hidden /> {cluster === "localnet" ? "Localnet" : "Devnet"} · test funds
    </span>
  );
}
