"use client";

export function NetworkBanner({ cluster }: { cluster: string }) {
  if (cluster === "mainnet") {
    return (
      <div style={{
        background: "#fff7ed", color: "#92400e", fontSize: 13, fontWeight: 500,
        textAlign: "center", padding: "8px 16px", borderBottom: "1px solid #fed7aa",
      }}>
        ⚠️ Mainnet — real money, keep amounts small
      </div>
    );
  }
  return (
    <div style={{
      background: "#eff6ff", color: "#1d4ed8", fontSize: 13, fontWeight: 500,
      textAlign: "center", padding: "8px 16px", borderBottom: "1px solid #bfdbfe",
    }}>
      🧪 DEVNET — test funds only, nothing real is charged
    </div>
  );
}
