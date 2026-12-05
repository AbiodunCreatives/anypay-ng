import s from "./ui.module.css";

/** Small pill telling the shopper which Solana network this checkout uses. */
export function NetworkBanner({ cluster }: { cluster: string }) {
  if (cluster === "mainnet") {
    return (
      <span className={`${s.pill} ${s.pillMainnet}`} title="Real money. Keep amounts small.">
        <span className={s.pillDot} aria-hidden /> Mainnet · real funds
      </span>
    );
  }
  return (
    <span className={`${s.pill} ${s.pillDevnet}`} title="Test funds only. Nothing real is charged.">
      <span className={s.pillDot} aria-hidden /> {cluster === "localnet" ? "Localnet" : "Devnet"} · test funds
    </span>
  );
}
