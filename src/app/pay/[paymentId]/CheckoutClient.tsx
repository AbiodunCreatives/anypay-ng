"use client";
import { useState, useEffect, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import type { PublicPayment } from "@/lib/payments/types";
import type { TokenListItem } from "@/lib/payments/service";
import { WalletProvider } from "@/components/WalletProvider";
import { NetworkBanner } from "@/components/NetworkBanner";
import { Attribution } from "@/components/Attribution";

type Props = {
  payment: PublicPayment;
  merchantName: string;
  cluster: string;
};

export function CheckoutClient(props: Props) {
  return (
    <WalletProvider cluster={props.cluster}>
      <Checkout {...props} />
    </WalletProvider>
  );
}

function Checkout({ payment, merchantName, cluster }: Props) {
  const { publicKey, signTransaction, connected, disconnect } = useWallet();
  const [tokens, setTokens] = useState<TokenListItem[] | null>(null);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [selected, setSelected] = useState<TokenListItem | null>(null);
  const [attempt, setAttempt] = useState<{ attemptId: string; transactionBase64: string; quoteExpiresAt: number; display: Record<string, string> } | null>(null);
  const [status, setStatus] = useState<string>(payment.status);
  const [signature, setSignature] = useState<string | null>(payment.paidSignature ?? null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [countdown, setCountdown] = useState(0);

  // Countdown timer for quote expiry
  useEffect(() => {
    if (!attempt) return;
    const tick = () => {
      const remaining = Math.max(0, Math.floor((attempt.quoteExpiresAt - Date.now()) / 1000));
      setCountdown(remaining);
      if (remaining === 0) setAttempt(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [attempt]);

  // Load tokens when wallet connects
  useEffect(() => {
    if (!connected || !publicKey) return;
    setTokenLoading(true);
    setTokens(null);
    fetch(`/api/payments/${payment.id}/tokens?wallet=${publicKey.toBase58()}`)
      .then((r) => r.json())
      .then((d: { tokens?: TokenListItem[] }) => setTokens(d.tokens ?? []))
      .catch(() => setTokens([]))
      .finally(() => setTokenLoading(false));
  }, [connected, publicKey, payment.id]);

  // Poll status while submitted
  useEffect(() => {
    if (status !== "submitted") return;
    const id = setInterval(async () => {
      try {
        const r = await fetch(`/api/payments/${payment.id}/status`);
        const d = await r.json() as { status: string; signature?: string };
        setStatus(d.status);
        if (d.signature) setSignature(d.signature);
        if (d.status === "confirmed" || d.status === "failed" || d.status === "expired") {
          clearInterval(id);
        }
      } catch {/* ignore */}
    }, 1500);
    return () => clearInterval(id);
  }, [status, payment.id]);

  const handleSelectToken = useCallback(async (token: TokenListItem) => {
    if (token.verdict === "stop") return;
    setSelected(token);
    setAttempt(null);
    setError(null);
    try {
      const r = await fetch(`/api/payments/${payment.id}/attempts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey!.toBase58(), inputMint: token.mint }),
      });
      const d = await r.json() as { attemptId?: string; transactionBase64?: string; quoteExpiresAt?: number; display?: Record<string, string>; error?: { code: string } };
      if (!r.ok || !d.transactionBase64) {
        setError(d.error?.code ?? "Failed to get quote");
        setSelected(null);
        return;
      }
      setAttempt({ attemptId: d.attemptId!, transactionBase64: d.transactionBase64, quoteExpiresAt: d.quoteExpiresAt!, display: d.display ?? {} });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
      setSelected(null);
    }
  }, [payment.id, publicKey]);

  const handlePay = useCallback(async () => {
    if (!attempt || !signTransaction) return;
    setPaying(true);
    setError(null);
    try {
      const txBytes = Buffer.from(attempt.transactionBase64, "base64");
      const tx = VersionedTransaction.deserialize(txBytes);
      const signed = await signTransaction(tx);
      const signedB64 = Buffer.from(signed.serialize()).toString("base64");

      const r = await fetch(`/api/payments/${payment.id}/attempts/${attempt.attemptId}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signedTransactionBase64: signedB64 }),
      });
      const d = await r.json() as { status?: string; error?: { code: string } };
      if (!r.ok) {
        setError(d.error?.code ?? "Submission failed");
        return;
      }
      setStatus("submitted");
      setAttempt(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "unknown";
      if (msg.includes("User rejected") || msg.includes("rejected")) {
        setError("You cancelled in your wallet. Nothing was sent.");
      } else {
        setError(msg);
      }
    } finally {
      setPaying(false);
    }
  }, [attempt, signTransaction, payment.id]);

  const fiatFormatted = new Intl.NumberFormat("en-NG", {
    style: "currency", currency: payment.fiatCurrency.toUpperCase(), maximumFractionDigits: 0,
  }).format(parseFloat(payment.fiatAmount));

  const usdcAmount = (BigInt(payment.usdcTargetAtomic) / 1_000_000n).toString() + "." +
    String(Number(BigInt(payment.usdcTargetAtomic) % 1_000_000n) / 1_000_000).slice(2, 4).padEnd(2, "0");

  if (status === "confirmed") {
    return (
      <Wrapper cluster={cluster}>
        <div style={cardStyle}>
          <div style={{ fontSize: 48, textAlign: "center", marginBottom: 16 }}>✅</div>
          <h2 style={{ textAlign: "center", fontSize: 20, fontWeight: 700 }}>Paid</h2>
          <p style={{ textAlign: "center", color: "#6b7280" }}>{merchantName} received {usdcAmount} USDC</p>
          {signature && (
            <a
              href={`https://solscan.io/tx/${signature}${cluster !== "mainnet" ? "?cluster=devnet" : ""}`}
              target="_blank" rel="noopener noreferrer"
              style={{ display: "block", textAlign: "center", marginTop: 12, color: "#2563eb", fontSize: 14 }}
            >
              View on Solscan →
            </a>
          )}
          <Attribution />
        </div>
      </Wrapper>
    );
  }

  if (status === "expired") {
    return (
      <Wrapper cluster={cluster}>
        <div style={cardStyle}>
          <h2>Link expired</h2>
          <p style={{ color: "#6b7280" }}>This payment link has expired. Ask the merchant for a new one.</p>
        </div>
      </Wrapper>
    );
  }

  return (
    <Wrapper cluster={cluster}>
      <div style={cardStyle}>
        {/* Header */}
        <div style={{ marginBottom: 20 }}>
          <p style={{ fontSize: 13, color: "#6b7280", margin: 0 }}>{merchantName} requests</p>
          <p style={{ fontSize: 32, fontWeight: 800, margin: "4px 0" }}>{fiatFormatted}</p>
          <p style={{ fontSize: 14, color: "#374151", margin: 0 }}>≈ {usdcAmount} USDC to the merchant</p>
          <p style={{ fontSize: 12, color: "#9ca3af", margin: "4px 0 0" }}>
            1 USDC = {parseFloat(payment.rate.fiatPerUsdc).toLocaleString("en-NG")} {payment.fiatCurrency.toUpperCase()} ·{" "}
            <a href="https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral" target="_blank" rel="noopener noreferrer" style={{ color: "#9ca3af" }}>
              Data by CoinGecko API
            </a>
          </p>
        </div>

        {/* Wallet connect */}
        <div style={{ marginBottom: 20 }}>
          <WalletMultiButton style={{ width: "100%", justifyContent: "center", minHeight: 44, borderRadius: 8 }} />
        </div>

        {/* Status: submitted */}
        {status === "submitted" && (
          <div style={{ textAlign: "center", padding: 16, background: "#f0fdf4", borderRadius: 8, color: "#166534" }}>
            <p style={{ margin: 0, fontWeight: 600 }}>Confirming on Solana…</p>
            <p style={{ margin: "4px 0 0", fontSize: 13 }}>This usually takes a few seconds.</p>
          </div>
        )}

        {/* Token list */}
        {connected && !attempt && status !== "submitted" && (
          <>
            {tokenLoading && <p style={{ textAlign: "center", color: "#6b7280" }}>Loading your tokens…</p>}
            {tokens && tokens.length === 0 && (
              <p style={{ textAlign: "center", color: "#6b7280" }}>No tokens found in this wallet.</p>
            )}
            {tokens && tokens.map((token) => (
              <TokenRow
                key={token.mint}
                token={token}
                fiatFormatted={fiatFormatted}
                onSelect={handleSelectToken}
                isSelected={selected?.mint === token.mint}
              />
            ))}
          </>
        )}

        {/* Review step */}
        {attempt && selected && (
          <div style={{ background: "#f9fafb", borderRadius: 8, padding: 16, border: "1px solid #e5e7eb" }}>
            <p style={{ fontWeight: 700, fontSize: 15, margin: "0 0 12px" }}>Review payment</p>
            <ReviewLine label="You pay" value={`≈ ${attempt.display.payAmount} ${attempt.display.payToken}`} />
            <ReviewLine label={`${merchantName} gets`} value={`${usdcAmount} USDC`} />
            <ReviewLine label="Any extra USDC" value="stays in your wallet" />
            <ReviewLine label="Quote valid" value={`0:${String(countdown).padStart(2, "0")}`} />
            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
              <button onClick={handlePay} disabled={paying || countdown === 0 || !signTransaction} style={btnPrimary}>
                {paying ? "Check wallet…" : `Pay ${fiatFormatted}`}
              </button>
              <button onClick={() => { setAttempt(null); setSelected(null); }} style={btnSecondary}>
                Change token
              </button>
            </div>
          </div>
        )}

        {/* Failed status */}
        {status === "failed" && (
          <div style={{ background: "#fef2f2", borderRadius: 8, padding: 12, color: "#991b1b", marginTop: 12 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>Payment didn't go through</p>
            <p style={{ margin: "4px 0 0", fontSize: 13 }}>Nothing was taken from your wallet. You can try again.</p>
            <button onClick={() => setStatus("created")} style={{ ...btnSecondary, marginTop: 8 }}>Try again</button>
          </div>
        )}

        {error && (
          <p style={{ color: "#dc2626", fontSize: 13, marginTop: 8 }}>{error}</p>
        )}

        <Attribution />
      </div>
    </Wrapper>
  );
}

function TokenRow({ token, fiatFormatted, onSelect, isSelected }: {
  token: TokenListItem;
  fiatFormatted: string;
  onSelect: (t: TokenListItem) => void;
  isSelected: boolean;
}) {
  const badgeColor = token.verdict === "go" ? "#16a34a" : token.verdict === "caution" ? "#d97706" : "#9ca3af";
  const badgeLabel = token.verdict === "go" ? "Can pay" : token.verdict === "caution" ? "Careful" : "Can't pay";
  const symbol = token.symbol.replace(/[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g, "").slice(0, 20);
  const name = token.name.replace(/[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g, "").slice(0, 32);

  return (
    <button
      onClick={() => token.verdict !== "stop" && onSelect(token)}
      disabled={token.verdict === "stop"}
      aria-disabled={token.verdict === "stop"}
      style={{
        width: "100%", display: "flex", alignItems: "center", gap: 12,
        padding: "12px", border: "1px solid",
        borderColor: isSelected ? "#2563eb" : "#e5e7eb",
        borderRadius: 8, background: "#fff", cursor: token.verdict === "stop" ? "not-allowed" : "pointer",
        marginBottom: 8, textAlign: "left", opacity: token.verdict === "stop" ? 0.6 : 1,
        minHeight: 44,
      }}
    >
      <div style={{ width: 36, height: 36, borderRadius: "50%", background: "#f3f4f6", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
        {symbol.slice(0, 2)}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>{symbol}</div>
        <div style={{ fontSize: 12, color: "#6b7280" }}>{name}</div>
        {token.verdict === "stop" && token.reasons[0] && (
          <div style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>
            {stopReason(token.reasons[0], fiatFormatted, symbol)}
          </div>
        )}
      </div>
      <div style={{ flexShrink: 0, textAlign: "right" }}>
        <div style={{ fontSize: 12, color: "#374151" }}>{(Number(BigInt(token.balanceAtomic)) / 10 ** token.decimals).toFixed(4)}</div>
        {token.valueUsd && <div style={{ fontSize: 11, color: "#9ca3af" }}>${token.valueUsd}</div>}
        <span style={{ fontSize: 11, color: badgeColor, fontWeight: 600 }}>{badgeLabel}</span>
      </div>
    </button>
  );
}

function ReviewLine({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
      <span style={{ color: "#6b7280" }}>{label}</span>
      <span style={{ fontWeight: 500 }}>{value}</span>
    </div>
  );
}

function Wrapper({ children, cluster }: { children: React.ReactNode; cluster: string }) {
  return (
    <>
      <NetworkBanner cluster={cluster} />
      <main style={{ maxWidth: 420, margin: "24px auto", padding: "0 16px" }} role="main">
        {children}
      </main>
    </>
  );
}

function stopReason(code: string, fiat: string, token: string): string {
  const reasons: Record<string, string> = {
    NO_PRICE: `We can't find a live price for ${token}, so we can't pay with it safely. Try SOL or USDC instead.`,
    THIN_LIQUIDITY: `There isn't enough money in ${token}'s trading pools to swap it safely. Try SOL or USDC instead.`,
    THIN_FOR_AMOUNT: `${token}'s trading pools are too small for a ${fiat} payment. Try a smaller amount or another token.`,
    STALE_TRADES: `Nobody has traded ${token} in the last hour, so its price can't be trusted right now.`,
    BONDING_CURVE: `${token} is still on its launch curve and can't be swapped reliably yet.`,
    HONEYPOT: `${token} looks like it can't be sold, so we won't use it.`,
    HIGH_PRICE_IMPACT: `Paying with ${token} would move its price by more than 1%, so you'd lose too much. Try SOL or USDC.`,
    RATE_MISMATCH: `The swap price for ${token} is more than 3% worse than the market price, so we stopped it to protect you.`,
    NO_ROUTE: `No exchange can swap ${token} to USDC right now. Try SOL or USDC instead.`,
    NOT_ENOUGH_BALANCE: `You don't have enough ${token} to cover ${fiat}.`,
    NEED_SOL_FOR_FEES: `You need about 0.01 SOL for network fees. Add a little SOL and try again.`,
  };
  return reasons[code] ?? `This token can't be used for this payment.`;
}

const cardStyle: React.CSSProperties = {
  background: "#fff", borderRadius: 16, border: "1px solid #e5e7eb",
  padding: 24, boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
};
const btnPrimary: React.CSSProperties = {
  flex: 1, padding: "12px 0", background: "#111827", color: "#fff",
  border: "none", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", minHeight: 44,
};
const btnSecondary: React.CSSProperties = {
  padding: "12px 16px", background: "#fff", color: "#374151",
  border: "1px solid #d1d5db", borderRadius: 8, fontSize: 14, cursor: "pointer", minHeight: 44,
};
