"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import type { PublicPayment } from "@/lib/payments/types";
import type { TokenListItem } from "@/lib/payments/service";
import { WalletProvider } from "@/components/WalletProvider";
import { AppShell } from "@/components/AppShell";
import { Attribution } from "@/components/Attribution";
import { TokenLogo } from "@/components/TokenLogo";
import { verdictDisplay } from "@/lib/liquidity/copy";
import { errorCopy } from "@/lib/payments/errorCopy";
import { formatUnits } from "@/lib/money/units";
import { formatUsdc, sanitizeTokenString } from "@/lib/money/format";
import s from "@/components/ui.module.css";

type Props = { payment: PublicPayment; merchantName: string; cluster: string };
type AttemptView = { attemptId: string; transactionBase64: string; quoteExpiresAt: number; display: Record<string, string> };

const TONE_CLASS = { go: s.badgeGo, caution: s.badgeCaution, stop: s.badgeStop } as const;
const ORDER = { go: 0, caution: 1, stop: 2 } as const;

export function CheckoutClient(props: Props) {
  return (
    <WalletProvider cluster={props.cluster}>
      <Checkout {...props} />
    </WalletProvider>
  );
}

function formatFiatDisplay(amount: string, currency: string, maxFrac = 0) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: maxFrac,
  }).format(parseFloat(amount));
}

function Checkout({ payment, merchantName, cluster }: Props) {
  const { publicKey, signTransaction, connected } = useWallet();
  const [reloadKey, setReloadKey] = useState(0);
  const [tokenState, setTokenState] = useState<{ key: string; tokens: TokenListItem[]; error: string | null } | null>(null);
  const [selected, setSelected]   = useState<TokenListItem | null>(null);
  const [quoting, setQuoting]     = useState(false);
  const [attempt, setAttempt]     = useState<AttemptView | null>(null);
  const [status, setStatus]       = useState<string>(payment.status);
  const [failCode, setFailCode]   = useState<string | null>(null);
  const [signature, setSignature] = useState(payment.paidSignature ?? null);
  const [error, setError]         = useState<string | null>(null);
  const [paying, setPaying]       = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [slowConfirm, setSlow]    = useState(false);

  const fiat = formatFiatDisplay(payment.fiatAmount, payment.fiatCurrency);
  const usdc = formatUsdc(BigInt(payment.usdcTargetAtomic));
  const rate = formatFiatDisplay(payment.rate.fiatPerUsdc, payment.fiatCurrency, 2);
  const initials = merchantName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  // Quote countdown
  useEffect(() => {
    if (!attempt) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((attempt.quoteExpiresAt - Date.now()) / 1000));
      setCountdown(left);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [attempt]);

  // Token list (keyed by wallet + reload counter so a stale response is never shown)
  const walletKey = connected && publicKey ? `${publicKey.toBase58()}:${reloadKey}` : null;
  const current = tokenState && tokenState.key === walletKey ? tokenState : null;
  const tokens = current?.tokens ?? null;
  const tokenError = current?.error ?? null;
  useEffect(() => {
    if (!walletKey) return;
    const wallet = walletKey.split(":")[0];
    let cancelled = false;
    fetch(`/api/payments/${payment.id}/tokens?wallet=${wallet}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({})) as { tokens?: TokenListItem[]; error?: { code: string } };
        if (cancelled) return;
        setTokenState({ key: walletKey, tokens: r.ok ? d.tokens ?? [] : [], error: r.ok ? null : errorCopy(d.error?.code) });
      })
      .catch(() => {
        if (!cancelled) setTokenState({ key: walletKey, tokens: [], error: "We couldn't load your tokens. Check your connection and try again." });
      });
    return () => { cancelled = true; };
  }, [walletKey, payment.id]);

  // Status polling while submitted
  useEffect(() => {
    if (status !== "submitted") return;
    const slow = setTimeout(() => setSlow(true), 2000);
    const id = setInterval(async () => {
      try {
        const r = await fetch(`/api/payments/${payment.id}/status`);
        const d = await r.json() as { status: string; signature?: string; error?: { code: string } };
        if (d.signature) setSignature(d.signature);
        if (d.error?.code) setFailCode(d.error.code);
        setStatus(d.status);
      } catch { /* keep polling */ }
    }, 1500);
    return () => { clearInterval(id); clearTimeout(slow); };
  }, [status, payment.id]);

  const sortedTokens = useMemo(
    () => (tokens ?? []).slice().sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict]),
    [tokens],
  );

  const handleSelectToken = useCallback(async (token: TokenListItem) => {
    if (token.verdict === "stop" || !publicKey) return;
    setSelected(token); setAttempt(null); setError(null); setQuoting(true);
    try {
      const r = await fetch(`/api/payments/${payment.id}/attempts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58(), inputMint: token.mint }),
      });
      const d = await r.json().catch(() => ({})) as Partial<AttemptView> & { error?: { code: string } };
      if (!r.ok || !d.transactionBase64 || !d.attemptId || !d.quoteExpiresAt) {
        setError(errorCopy(d.error?.code)); setSelected(null); return;
      }
      setAttempt({ attemptId: d.attemptId, transactionBase64: d.transactionBase64, quoteExpiresAt: d.quoteExpiresAt, display: d.display ?? {} });
    } catch {
      setError("We couldn't reach the server. Check your connection and try again."); setSelected(null);
    } finally { setQuoting(false); }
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
      const d = await r.json().catch(() => ({})) as { signature?: string; error?: { code: string } };
      if (!r.ok) { setError(errorCopy(d.error?.code)); if (d.error?.code === "QUOTE_EXPIRED") setAttempt(null); return; }
      if (d.signature) setSignature(d.signature);
      setSlow(false); setStatus("submitted"); setAttempt(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message.toLowerCase() : "";
      setError(errorCopy(msg.includes("reject") || msg.includes("cancel") ? "USER_REJECTED" : msg.includes("disconnect") ? "WALLET_DISCONNECTED" : null));
    } finally { setPaying(false); }
  }, [attempt, signTransaction, payment.id]);

  const solscan = signature ? `https://solscan.io/tx/${signature}${cluster !== "mainnet" ? "?cluster=devnet" : ""}` : null;

  // ── Confirmed (only after server-side verifyPayment) ───────────────────
  if (status === "confirmed") {
    return (
      <AppShell cluster={cluster}>
        <div className={`${s.card} ${s.cardFlush}`}>
          <div className={s.success}>
            <div className={s.check} aria-hidden>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <p className={s.eyebrow}>Paid ✓</p>
            <div className={s.successAmount}>{fiat}</div>
            <p className={s.muted}>{merchantName} received {usdc} USDC.</p>
          </div>
          <div className={s.section}>
            <div className={s.lines}>
              <div className={s.line}><span className={s.lineLabel}>Merchant</span><span className={s.lineValue}>{merchantName}</span></div>
              <div className={s.line}><span className={s.lineLabel}>Merchant received</span><span className={s.lineValue}>{usdc} USDC</span></div>
              {selected && <div className={s.line}><span className={s.lineLabel}>Paid with</span><span className={s.lineValue}>{sanitizeTokenString(selected.symbol, 10)}</span></div>}
            </div>
            <div className={s.btnRow}>
              <Link href={`/pay/${payment.id}/receipt`} className={`${s.btn} ${s.btnPrimary}`}>View receipt</Link>
              {solscan && <a href={solscan} target="_blank" rel="noopener noreferrer" className={`${s.btn} ${s.btnGhost}`}>View on Solscan ↗</a>}
            </div>
            <Attribution />
          </div>
        </div>
      </AppShell>
    );
  }

  // ── Payment link expired ───────────────────────────────────────────────
  if (status === "expired") {
    return (
      <AppShell cluster={cluster}>
        <div className={`${s.card} ${s.empty}`}>
          <div className={s.emptyIcon} aria-hidden>⏳</div>
          <h1 className={s.h2}>This payment link has expired</h1>
          <p className={s.muted} style={{ marginTop: 6 }}>Ask {merchantName} for a new one. Nothing was charged.</p>
        </div>
      </AppShell>
    );
  }

  const stepIndex = status === "submitted" ? 3 : attempt ? 2 : connected ? 1 : 0;
  const stepLabels = ["Connect your wallet", "Choose a token", "Review and pay", "Confirming"];
  const failedVerify = status === "failed" && failCode === "VERIFY_MISMATCH";

  return (
    <AppShell cluster={cluster}>
      <div className={`${s.card} ${s.cardFlush}`}>
        {/* Amount hero */}
        <div className={s.hero}>
          <span className={s.merchant}><span className={s.merchantAvatar} aria-hidden>{initials}</span>{merchantName}</span>
          <div className={s.amount}>{fiat}</div>
          <div className={s.amountSub}>Merchant gets {usdc} USDC</div>
          <div className={s.rateLine}>
            1 USDC = {rate} ·{" "}
            <a href="https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral" target="_blank" rel="noopener noreferrer">Data by CoinGecko API</a>
          </div>
        </div>

        <div className={s.steps} aria-hidden>
          {stepLabels.map((l, i) => <span key={l} className={`${s.step} ${i <= stepIndex ? s.stepOn : ""}`} />)}
        </div>
        <p className={s.stepLabel}>Step {stepIndex + 1} of 4 · {stepLabels[stepIndex]}</p>

        <div className={s.section}>
          {/* Submitted: live status */}
          {status === "submitted" && (
            <div aria-live="polite">
              <div className={s.status}>
                <span className={s.spinner} />
                <div>
                  <p className={s.statusTitle}>{slowConfirm ? "Confirming on Solana…" : "Sending your payment…"}</p>
                  <p className={s.small}>{slowConfirm ? "This usually takes a few seconds." : "Please keep this page open."}</p>
                </div>
              </div>
              <ol className={s.timeline}>
                <li className={`${s.tlItem} ${s.tlDone}`}><span className={s.tlDot}>✓</span>Approved in your wallet</li>
                <li className={`${s.tlItem} ${slowConfirm ? s.tlDone : s.tlActive}`}><span className={s.tlDot}>{slowConfirm ? "✓" : ""}</span>Sent to Solana</li>
                <li className={`${s.tlItem} ${slowConfirm ? s.tlActive : ""}`}><span className={s.tlDot} />Merchant receives {usdc} USDC</li>
              </ol>
            </div>
          )}

          {/* Failed */}
          {status === "failed" && (
            <div className={`${s.notice} ${failedVerify ? s.noticeWarn : s.noticeError}`} role="alert" style={{ marginTop: 0, marginBottom: 16, flexDirection: "column" }}>
              <span className={s.noticeTitle}>Payment didn&apos;t go through</span>
              <span>{errorCopy(failCode ?? "NOT_LANDED")}{failedVerify ? ` Reference ${payment.id.slice(0, 8)}.` : ""}</span>
              {!failedVerify && (
                <button type="button" className={`${s.btn} ${s.btnGhost}`} style={{ height: 42, marginTop: 6 }}
                  onClick={() => { setStatus("created"); setFailCode(null); setSelected(null); }}>Try again</button>
              )}
            </div>
          )}

          {/* Not connected */}
          {!connected && status !== "submitted" && !failedVerify && (
            <div className={s.stack}>
              <div>
                <h2 className={s.h2}>Pay with any Solana token</h2>
                <p className={s.muted} style={{ marginTop: 4, fontSize: 14 }}>
                  Connect Phantom, Solflare or Backpack. We&apos;ll show which of your tokens can cover {fiat}.
                </p>
              </div>
              <WalletMultiButton>Connect wallet</WalletMultiButton>
              <p className={s.small} style={{ textAlign: "center" }}>You approve every payment in your wallet. We never hold your funds.</p>
            </div>
          )}

          {/* Token list */}
          {connected && !attempt && status !== "submitted" && status !== "failed" && (
            <div>
              <div className={s.listHead}>
                <h2 className={s.h2}>Pay with</h2>
                <WalletChip />
              </div>
              {tokens === null && (
                <div className={s.tokenList} aria-busy="true" aria-label="Loading your tokens">
                  <div className={s.skeleton} /><div className={s.skeleton} /><div className={s.skeleton} />
                </div>
              )}
              {tokens !== null && tokenError && (
                <div className={`${s.notice} ${s.noticeError}`} role="alert" style={{ marginTop: 0, alignItems: "center", justifyContent: "space-between" }}>
                  <span>{tokenError}</span>
                  <button type="button" className={s.btnText} onClick={() => setReloadKey((k) => k + 1)}>Retry</button>
                </div>
              )}
              {tokens !== null && !tokenError && sortedTokens.length === 0 && (
                <div className={s.empty}>
                  <div className={s.emptyIcon} aria-hidden>👛</div>
                  <p className={s.statusTitle}>No tokens in this wallet yet</p>
                  <p className={s.small} style={{ marginTop: 4 }}>Add some SOL or USDC, then refresh.</p>
                  <button type="button" className={s.btnText} style={{ marginTop: 8 }} onClick={() => setReloadKey((k) => k + 1)}>Refresh</button>
                </div>
              )}
              {sortedTokens.length > 0 && (
                <div className={s.tokenList}>
                  {sortedTokens.map((token) => (
                    <TokenRow key={token.mint} token={token} fiat={fiat} usdc={usdc}
                      onSelect={handleSelectToken} quoting={quoting && selected?.mint === token.mint}
                      disabled={quoting} />
                  ))}
                </div>
              )}
              {sortedTokens.length > 0 && <Attribution />}
            </div>
          )}

          {/* Review */}
          {attempt && selected && status !== "submitted" && (
            <Review attempt={attempt} token={selected} fiat={fiat} usdc={usdc} rate={rate} merchantName={merchantName}
              countdown={countdown} paying={paying} canSign={!!signTransaction}
              onPay={handlePay} onRefresh={() => handleSelectToken(selected)}
              onBack={() => { setAttempt(null); setSelected(null); setError(null); }} />
          )}

          {error && <div className={`${s.notice} ${s.noticeError}`} role="alert">{error}</div>}
        </div>
      </div>
    </AppShell>
  );
}

function WalletChip() {
  const { publicKey, disconnect } = useWallet();
  if (!publicKey) return null;
  const k = publicKey.toBase58();
  return (
    <button type="button" className={s.btnText} style={{ color: "var(--text2)", fontWeight: 500 }} onClick={() => disconnect()}
      title="Disconnect wallet">
      {k.slice(0, 4)}…{k.slice(-4)} · Disconnect
    </button>
  );
}

function TokenRow({ token, fiat, usdc, onSelect, quoting, disabled }: {
  token: TokenListItem; fiat: string; usdc: string;
  onSelect: (t: TokenListItem) => void; quoting: boolean; disabled: boolean;
}) {
  const symbol = sanitizeTokenString(token.symbol, 10) || "?";
  const name   = sanitizeTokenString(token.name, 28);
  const bal    = formatUnits(BigInt(token.balanceAtomic), token.decimals, 4);
  const v = verdictDisplay({
    verdict: token.verdict, stops: token.stops, cautions: token.cautions, symbol, fiat,
    needed: symbol === "USDC" ? usdc : undefined, have: symbol === "USDC" ? bal : undefined,
  });
  const canPay = v.tone !== "stop";
  const usd = token.valueUsd ? `$${Number(token.valueUsd).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : null;

  return (
    <button type="button" onClick={() => canPay && onSelect(token)} disabled={!canPay || disabled}
      className={`${s.token} ${!canPay ? s.tokenDisabled : ""} ${quoting ? s.tokenSelected : ""}`}
      aria-label={`${symbol}: ${v.badge}${v.line ? `. ${v.line}` : ""}`}>
      <TokenLogo url={token.logoUrl} symbol={symbol} />
      <div className={s.tokenMain}>
        <div className={s.tokenSym}>{symbol}<span className={`${s.badge} ${TONE_CLASS[v.tone]}`}>{v.badge}</span></div>
        <div className={s.tokenName}>{name}</div>
        {v.line && <div className={s.tokenLine}>{v.line}</div>}
      </div>
      <div className={s.tokenRight}>
        <div className={s.tokenBal}>{bal}</div>
        {usd && <div className={s.tokenUsd}>{usd}</div>}
      </div>
      {quoting ? <span className={`${s.spinner} ${s.spinnerSm}`} aria-label="Getting a quote" />
        : canPay ? <svg className={s.chev} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}
    </button>
  );
}

function Review({ attempt, token, fiat, usdc, rate, merchantName, countdown, paying, canSign, onPay, onRefresh, onBack }: {
  attempt: AttemptView; token: TokenListItem; fiat: string; usdc: string; rate: string; merchantName: string;
  countdown: number; paying: boolean; canSign: boolean; onPay: () => void; onRefresh: () => void; onBack: () => void;
}) {
  const symbol = sanitizeTokenString(attempt.display.payToken || token.symbol, 10);
  let payAmount = "";
  try { payAmount = formatUnits(BigInt(attempt.display.payAmount ?? "0"), token.decimals, 6); } catch { payAmount = "—"; }
  const mm = Math.floor(countdown / 60);
  const ss = String(countdown % 60).padStart(2, "0");
  const expired = countdown === 0;
  const isDirect = sanitizeTokenString(token.symbol, 10) === "USDC";

  return (
    <div>
      <div className={s.reviewHead}>
        <TokenLogo url={token.logoUrl} symbol={symbol} size={44} />
        <div>
          <p className={s.small}>Review</p>
          <h2 className={s.h2}>Pay {fiat} with {symbol}</h2>
        </div>
      </div>
      <div className={s.lines}>
        <div className={`${s.line} ${s.lineStrong}`}><span className={s.lineLabel}>You pay</span><span className={s.lineValue}>≈ {payAmount} {symbol}</span></div>
        <div className={s.line}><span className={s.lineLabel}>{merchantName} gets</span><span className={s.lineValue}>{usdc} USDC</span></div>
        <div className={s.line}><span className={s.lineLabel}>Network fee</span><span className={s.lineValue}>A tiny amount of SOL</span></div>
        {!isDirect && <div className={s.line}><span className={s.lineLabel}>Extra USDC</span><span className={s.lineValue}>Stays in your wallet</span></div>}
        <div className={s.line}>
          <span className={s.lineLabel}>Quote valid for</span>
          <span className={`${s.timer} ${countdown < 10 ? s.timerLow : ""}`}>{expired ? "Expired" : `${mm}:${ss}`}</span>
        </div>
      </div>
      <p className={s.rateLine} style={{ textAlign: "center" }}>
        1 USDC = {rate} ·{" "}
        <a href="https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral" target="_blank" rel="noopener noreferrer">Data by CoinGecko API</a>
      </p>
      <div className={s.btnRow}>
        {expired ? (
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={onRefresh}>This quote ran out · Get a fresh one</button>
        ) : (
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={onPay} disabled={paying || !canSign}>
            {paying ? <><span className={`${s.spinner} ${s.spinnerSm} ${s.spinnerLight}`} /> Check your wallet…</> : `Pay ${fiat}`}
          </button>
        )}
        <button type="button" className={`${s.btn} ${s.btnGhost}`} onClick={onBack} disabled={paying}>Choose another token</button>
      </div>
      {paying && <p className={s.small} style={{ textAlign: "center", marginTop: 10 }}>Check your wallet and approve the payment.</p>}
    </div>
  );
}
