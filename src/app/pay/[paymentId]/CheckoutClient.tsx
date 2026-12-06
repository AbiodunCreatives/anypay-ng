"use client";
import { useState, useEffect, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import type { PublicPayment } from "@/lib/payments/types";
import type { TokenListItem } from "@/lib/payments/service";
import { WalletProvider } from "@/components/WalletProvider";

type Props = { payment: PublicPayment; merchantName: string; cluster: string };

export function CheckoutClient(props: Props) {
  return (
    <WalletProvider cluster={props.cluster}>
      <Checkout {...props} />
    </WalletProvider>
  );
}

function Checkout({ payment, merchantName, cluster }: Props) {
  const { publicKey, signTransaction, connected } = useWallet();
  const [tokens, setTokens]         = useState<TokenListItem[] | null>(null);
  const [tokenLoading, setTL]       = useState(false);
  const [selected, setSelected]     = useState<TokenListItem | null>(null);
  const [attempt, setAttempt]       = useState<{ attemptId: string; transactionBase64: string; quoteExpiresAt: number; display: Record<string, string> } | null>(null);
  const [status, setStatus]         = useState(payment.status);
  const [signature, setSignature]   = useState(payment.paidSignature ?? null);
  const [error, setError]           = useState<string | null>(null);
  const [paying, setPaying]         = useState(false);
  const [countdown, setCountdown]   = useState(0);

  useEffect(() => {
    if (!attempt) return;
    const tick = () => {
      const s = Math.max(0, Math.floor((attempt.quoteExpiresAt - Date.now()) / 1000));
      setCountdown(s);
      if (s === 0) setAttempt(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [attempt]);

  useEffect(() => {
    if (!connected || !publicKey) return;
    setTL(true); setTokens(null);
    fetch(`/api/payments/${payment.id}/tokens?wallet=${publicKey.toBase58()}`)
      .then(r => r.json())
      .then((d: { tokens?: TokenListItem[] }) => setTokens(d.tokens ?? []))
      .catch(() => setTokens([]))
      .finally(() => setTL(false));
  }, [connected, publicKey, payment.id]);

  useEffect(() => {
    if (status !== "submitted") return;
    const id = setInterval(async () => {
      try {
        const r = await fetch(`/api/payments/${payment.id}/status`);
        const d = await r.json() as { status: string; signature?: string };
        setStatus(d.status);
        if (d.signature) setSignature(d.signature);
        if (["confirmed","failed","expired"].includes(d.status)) clearInterval(id);
      } catch {/* ignore */}
    }, 1500);
    return () => clearInterval(id);
  }, [status, payment.id]);

  const handleSelectToken = useCallback(async (token: TokenListItem) => {
    if (token.verdict === "stop") return;
    setSelected(token); setAttempt(null); setError(null);
    try {
      const r = await fetch(`/api/payments/${payment.id}/attempts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey!.toBase58(), inputMint: token.mint }),
      });
      const d = await r.json() as { attemptId?: string; transactionBase64?: string; quoteExpiresAt?: number; display?: Record<string, string>; error?: { code: string } };
      if (!r.ok || !d.transactionBase64) { setError(d.error?.code ?? "Failed to get quote"); setSelected(null); return; }
      setAttempt({ attemptId: d.attemptId!, transactionBase64: d.transactionBase64, quoteExpiresAt: d.quoteExpiresAt!, display: d.display ?? {} });
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); setSelected(null); }
  }, [payment.id, publicKey]);

  const handlePay = useCallback(async () => {
    if (!attempt || !signTransaction) return;
    setPaying(true); setError(null);
    try {
      const tx = VersionedTransaction.deserialize(Buffer.from(attempt.transactionBase64, "base64"));
      const signed = await signTransaction(tx);
      const r = await fetch(`/api/payments/${payment.id}/attempts/${attempt.attemptId}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signedTransactionBase64: Buffer.from(signed.serialize()).toString("base64") }),
      });
      const d = await r.json() as { error?: { code: string } };
      if (!r.ok) { setError(d.error?.code ?? "Submission failed"); return; }
      setStatus("submitted"); setAttempt(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "unknown";
      setError(msg.includes("rejected") ? "Cancelled in wallet — nothing was sent." : msg);
    } finally { setPaying(false); }
  }, [attempt, signTransaction, payment.id]);

  const fiatFormatted = new Intl.NumberFormat("en-NG", {
    style: "currency", currency: payment.fiatCurrency.toUpperCase(), maximumFractionDigits: 0,
  }).format(parseFloat(payment.fiatAmount));

  const usdcAmt = (Number(BigInt(payment.usdcTargetAtomic)) / 1_000_000).toFixed(2);

  // ── Confirmed ──────────────────────────────────────────────────────────────
  if (status === "confirmed") return (
    <Screen>
      <div style={S.successRing}>
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="23" stroke="var(--green)" strokeWidth="2" />
          <path d="M14 24l7 7 13-13" stroke="var(--green)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </div>
      <h2 style={S.successTitle}>Payment confirmed</h2>
      <p style={S.sub}>{merchantName} received {usdcAmt} USDC</p>
      {signature && (
        <a href={`https://solscan.io/tx/${signature}${cluster !== "mainnet" ? "?cluster=devnet" : ""}`}
          target="_blank" rel="noopener noreferrer" style={S.link}>
          View on Solscan →
        </a>
      )}
      <PoweredBy />
    </Screen>
  );

  // ── Expired ────────────────────────────────────────────────────────────────
  if (status === "expired") return (
    <Screen>
      <div style={{ fontSize: 40, textAlign: "center", marginBottom: 12 }}>⏳</div>
      <h2 style={{ ...S.successTitle, color: "var(--text2)" }}>Link expired</h2>
      <p style={S.sub}>Ask {merchantName} for a new payment link.</p>
    </Screen>
  );

  // ── Main checkout ──────────────────────────────────────────────────────────
  return (
    <Screen>
      {cluster !== "mainnet" && (
        <div style={S.devBanner}>🧪 Devnet — test funds only</div>
      )}

      {/* Amount header */}
      <div style={S.amountBlock}>
        <span style={S.merchantLabel}>{merchantName}</span>
        <div style={S.amount}>{fiatFormatted}</div>
        <div style={S.usdcLine}>≈ {usdcAmt} USDC</div>
      </div>

      {/* Wallet button */}
      <div style={{ marginBottom: 20 }}>
        <WalletMultiButton style={{
          width: "100%", justifyContent: "center", minHeight: 48,
          borderRadius: "var(--radius-sm)", background: "var(--accent)",
          fontSize: 15, fontWeight: 600,
        }} />
      </div>

      {/* Submitting */}
      {status === "submitted" && (
        <div style={S.submitting}>
          <Spinner />
          <div>
            <p style={{ fontWeight: 600, margin: 0 }}>Confirming on Solana…</p>
            <p style={{ fontSize: 13, color: "var(--text2)", margin: "2px 0 0" }}>Usually takes a few seconds</p>
          </div>
        </div>
      )}

      {/* Token list */}
      {connected && !attempt && status !== "submitted" && (
        <div>
          {tokenLoading && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0", color: "var(--text2)", fontSize: 14 }}>
              <Spinner size={16} /> Loading your tokens…
            </div>
          )}
          {tokens && tokens.length === 0 && (
            <p style={{ color: "var(--text2)", fontSize: 14, textAlign: "center", padding: "16px 0" }}>
              No tokens found in this wallet.
            </p>
          )}
          {tokens && tokens.map(token => (
            <TokenRow key={token.mint} token={token} fiatFormatted={fiatFormatted}
              onSelect={handleSelectToken} isSelected={selected?.mint === token.mint} />
          ))}
        </div>
      )}

      {/* Review */}
      {attempt && selected && (
        <div style={S.reviewBox}>
          <p style={{ fontWeight: 700, fontSize: 15, margin: "0 0 14px", color: "var(--text)" }}>Review payment</p>
          <ReviewLine label="You send"           value={`≈ ${attempt.display.payAmount} ${attempt.display.payToken}`} />
          <ReviewLine label={`${merchantName} gets`} value={`${usdcAmt} USDC`} />
          <ReviewLine label="Extra USDC"         value="stays in your wallet" />
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, marginTop: 4 }}>
            <span style={{ fontSize: 13, color: "var(--text2)" }}>Quote expires</span>
            <span style={{ fontWeight: 700, fontSize: 15, color: countdown < 10 ? "var(--red)" : "var(--green)" }}>
              0:{String(countdown).padStart(2, "0")}
            </span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={handlePay} disabled={paying || countdown === 0 || !signTransaction} style={S.btnPrimary}>
              {paying ? "Check wallet…" : `Pay ${fiatFormatted}`}
            </button>
            <button onClick={() => { setAttempt(null); setSelected(null); }} style={S.btnGhost}>
              Back
            </button>
          </div>
        </div>
      )}

      {/* Failed */}
      {status === "failed" && (
        <div style={S.errorBox}>
          <p style={{ fontWeight: 600, margin: "0 0 4px" }}>Payment failed</p>
          <p style={{ fontSize: 13, color: "var(--text2)", margin: "0 0 10px" }}>Nothing was taken. You can try again.</p>
          <button onClick={() => setStatus("created")} style={S.btnGhost}>Try again</button>
        </div>
      )}

      {error && <p style={S.errorText}>{error}</p>}

      <PoweredBy />
    </Screen>
  );
}

// ── Sub-components ──────────────────────────────────────────────────────────

function TokenRow({ token, fiatFormatted, onSelect, isSelected }: {
  token: TokenListItem; fiatFormatted: string;
  onSelect: (t: TokenListItem) => void; isSelected: boolean;
}) {
  const canPay = token.verdict !== "stop";
  const symbol = token.symbol.replace(/[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g, "").slice(0, 10);
  const name   = token.name.replace(/[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g, "").slice(0, 28);
  const bal    = (Number(BigInt(token.balanceAtomic)) / 10 ** token.decimals).toFixed(4);

  const badgeStyle: React.CSSProperties = {
    fontSize: 10, fontWeight: 700, letterSpacing: "0.04em",
    padding: "2px 7px", borderRadius: 99,
    background: token.verdict === "go" ? "rgba(20,241,149,0.12)" : token.verdict === "caution" ? "rgba(245,158,11,0.12)" : "rgba(144,144,168,0.12)",
    color: token.verdict === "go" ? "var(--green)" : token.verdict === "caution" ? "var(--amber)" : "var(--text3)",
  };

  return (
    <button onClick={() => canPay && onSelect(token)} disabled={!canPay}
      style={{
        width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px",
        border: "1px solid", borderColor: isSelected ? "var(--accent)" : "var(--border)",
        borderRadius: "var(--radius-sm)", background: isSelected ? "rgba(153,69,255,0.07)" : "var(--surface2)",
        cursor: canPay ? "pointer" : "not-allowed", marginBottom: 8, textAlign: "left",
        opacity: canPay ? 1 : 0.5, minHeight: 60, transition: "border-color 0.15s, background 0.15s",
      }}>
      {/* Avatar */}
      <div style={{
        width: 38, height: 38, borderRadius: "50%", background: "var(--surface)",
        border: "1px solid var(--border)", display: "flex", alignItems: "center",
        justifyContent: "center", fontWeight: 800, fontSize: 13, flexShrink: 0, color: "var(--text2)",
      }}>
        {symbol.slice(0, 2)}
      </div>
      {/* Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14, color: "var(--text)" }}>{symbol}</div>
        <div style={{ fontSize: 12, color: "var(--text3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
        {!canPay && token.reasons[0] && (
          <div style={{ fontSize: 11, color: "var(--text3)", marginTop: 2 }}>{stopReason(token.reasons[0], fiatFormatted, symbol)}</div>
        )}
      </div>
      {/* Right */}
      <div style={{ flexShrink: 0, textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>{bal}</span>
        {token.valueUsd && <span style={{ fontSize: 11, color: "var(--text3)" }}>${token.valueUsd}</span>}
        <span style={badgeStyle}>{token.verdict === "go" ? "Pay" : token.verdict === "caution" ? "Caution" : "Can't pay"}</span>
      </div>
    </button>
  );
}

function ReviewLine({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 10 }}>
      <span style={{ color: "var(--text2)" }}>{label}</span>
      <span style={{ fontWeight: 500, color: "var(--text)" }}>{value}</span>
    </div>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ minHeight: "100dvh", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "24px 16px 48px" }}>
      <div style={{ width: "100%", maxWidth: 420 }}>{children}</div>
    </main>
  );
}

function Spinner({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none"
      style={{ animation: "spin 0.8s linear infinite", flexShrink: 0 }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <circle cx="10" cy="10" r="8" stroke="var(--text3)" strokeWidth="2" />
      <path d="M10 2a8 8 0 018 8" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PoweredBy() {
  return (
    <p style={{ fontSize: 11, color: "var(--text3)", textAlign: "center", marginTop: 24 }}>
      Prices by{" "}
      <a href="https://www.coingecko.com/en/api?utm_source=anypay-ng" target="_blank" rel="noopener noreferrer"
        style={{ color: "var(--text3)", textDecoration: "underline" }}>CoinGecko</a>
      {" "}· Swaps by{" "}
      <a href="https://jup.ag" target="_blank" rel="noopener noreferrer"
        style={{ color: "var(--text3)", textDecoration: "underline" }}>Jupiter</a>
    </p>
  );
}

function stopReason(code: string, fiat: string, token: string): string {
  const r: Record<string, string> = {
    NO_PRICE: `No live price for ${token}`,
    THIN_LIQUIDITY: `Not enough liquidity`,
    THIN_FOR_AMOUNT: `Pool too small for ${fiat}`,
    STALE_TRADES: `No recent trades`,
    BONDING_CURVE: `Still on launch curve`,
    HONEYPOT: `Can't be sold`,
    HIGH_PRICE_IMPACT: `Price impact too high`,
    RATE_MISMATCH: `Price 3%+ off market`,
    NO_ROUTE: `No swap route`,
    NOT_ENOUGH_BALANCE: `Insufficient balance`,
    NEED_SOL_FOR_FEES: `Need ~0.01 SOL for fees`,
  };
  return r[code] ?? "Can't use for this payment";
}

// ── Styles ──────────────────────────────────────────────────────────────────

const S = {
  devBanner: {
    background: "rgba(153,69,255,0.1)", border: "1px solid rgba(153,69,255,0.25)",
    borderRadius: "var(--radius-sm)", padding: "8px 12px", fontSize: 13,
    color: "var(--accent)", textAlign: "center", marginBottom: 16,
  } as React.CSSProperties,

  amountBlock: {
    textAlign: "center", padding: "28px 0 24px",
  } as React.CSSProperties,

  merchantLabel: {
    display: "block", fontSize: 13, color: "var(--text2)", marginBottom: 6, letterSpacing: "0.02em",
  } as React.CSSProperties,

  amount: {
    fontSize: 44, fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)", lineHeight: 1.1,
  } as React.CSSProperties,

  usdcLine: {
    fontSize: 15, color: "var(--text2)", marginTop: 6,
  } as React.CSSProperties,

  submitting: {
    display: "flex", alignItems: "center", gap: 14,
    background: "rgba(20,241,149,0.07)", border: "1px solid rgba(20,241,149,0.2)",
    borderRadius: "var(--radius-sm)", padding: "14px 16px", marginBottom: 16,
  } as React.CSSProperties,

  reviewBox: {
    background: "var(--surface2)", border: "1px solid var(--border)",
    borderRadius: "var(--radius)", padding: "18px 16px", marginBottom: 12,
  } as React.CSSProperties,

  errorBox: {
    background: "rgba(255,79,79,0.08)", border: "1px solid rgba(255,79,79,0.25)",
    borderRadius: "var(--radius-sm)", padding: "14px 16px", marginTop: 12,
  } as React.CSSProperties,

  errorText: {
    color: "var(--red)", fontSize: 13, marginTop: 10,
  } as React.CSSProperties,

  successRing: {
    display: "flex", justifyContent: "center", marginBottom: 16, marginTop: 16,
  } as React.CSSProperties,

  successTitle: {
    fontSize: 22, fontWeight: 700, textAlign: "center", marginBottom: 8,
  } as React.CSSProperties,

  sub: {
    fontSize: 15, color: "var(--text2)", textAlign: "center", marginBottom: 16,
  } as React.CSSProperties,

  link: {
    display: "block", textAlign: "center", color: "var(--accent)", fontSize: 14, marginTop: 4,
  } as React.CSSProperties,

  btnPrimary: {
    flex: 1, padding: "13px 0", background: "var(--accent)", color: "#fff",
    border: "none", borderRadius: "var(--radius-sm)", fontSize: 15, fontWeight: 700,
    cursor: "pointer", minHeight: 48,
  } as React.CSSProperties,

  btnGhost: {
    padding: "13px 18px", background: "transparent", color: "var(--text2)",
    border: "1px solid var(--border)", borderRadius: "var(--radius-sm)",
    fontSize: 14, cursor: "pointer", minHeight: 48,
  } as React.CSSProperties,
};
