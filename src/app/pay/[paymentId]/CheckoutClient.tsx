"use client";
import { isOnChainSignature } from "@/lib/ui/format";
import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import type { PublicPayment, PublicPayout } from "@/lib/payments/types";
import type { TokenListItem, PendingQuote } from "@/lib/payments/service";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { describePayment, payoutStepLabel } from "@/lib/checkout/copy";
import { AppShell } from "@/components/AppShell";
import { Attribution } from "@/components/Attribution";
import { TokenLogo } from "@/components/TokenLogo";
import { verdictDisplay } from "@/lib/liquidity/copy";
import { errorCopy } from "@/lib/payments/errorCopy";
import { formatUnits } from "@/lib/money/units";
import { formatUsdc, sanitizeTokenString } from "@/lib/money/format";
import { solanaPayUrl } from "@/lib/solanaPay/messages";
import {
  checkoutView, stepIndex as viewStep, shouldPoll, countdown, defaultMint, isMobileUserAgent, STEP_LABELS,
} from "@/lib/checkout/flow";
import s from "@/components/ui.module.css";

type Props = { payment: PublicPayment; merchantName: string; cluster: string };
type StatusBody = { status: string; signature?: string; error?: { code: string }; pending?: PendingQuote };

const TONE_CLASS = { go: s.badgeGo, caution: s.badgeCaution, stop: s.badgeStop } as const;
const POLL_MS = 2000;

function formatFiatDisplay(amount: string, currency: string, maxFrac = 0) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: maxFrac,
  }).format(parseFloat(amount));
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/**
 * Scan-to-pay checkout. There is no wallet connection: the shopper picks a token, then scans a Solana Pay QR
 * (or taps "Open in wallet" on a phone). The wallet asks our server for the tx, the shopper approves it once,
 * and this page follows the payment through the status endpoint until it is verified on chain.
 */
export function CheckoutClient({ payment, merchantName, cluster }: Props) {
  const [tokens, setTokens]         = useState<TokenListItem[] | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const router = useRouter();
  const [reloadKey, setReloadKey]   = useState(0);
  const [extraMint, setExtraMint]   = useState<string | null>(null);
  const [mintInput, setMintInput]   = useState("");
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [choosing, setChoosing]     = useState(false);
  const [status, setStatus]         = useState<string>(payment.status);
  const [pending, setPending]       = useState<PendingQuote | null>(null);
  const [failCode, setFailCode]     = useState<string | null>(null);
  const [signature, setSignature]   = useState(payment.paidSignature ?? null);
  const [payout, setPayout]         = useState<PublicPayout | undefined>(payment.payout);
  const [origin, setOrigin]         = useState<string | null>(null);
  const [mobile, setMobile]         = useState(false);
  const [showQr, setShowQr]         = useState(false);
  const [qr, setQr]                 = useState<{ url: string; data: string } | null>(null);

  const fiat = formatFiatDisplay(payment.fiatAmount, payment.fiatCurrency);
  const usdc = formatUsdc(BigInt(payment.usdcTargetAtomic));
  const rate = formatFiatDisplay(payment.rate.fiatPerUsdc, payment.fiatCurrency, 2);
  const initials = merchantName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  // Browser-only values (window) are read after mount so server and client render the same first frame.
  useEffect(() => {
    const t = setTimeout(() => { setOrigin(window.location.origin); setMobile(isMobileUserAgent(navigator.userAgent)); }, 0);
    return () => clearTimeout(t);
  }, []);

  // Token list with live liquidity verdicts (no balances: we never see the wallet)
  useEffect(() => {
    let cancelled = false;
    const q = extraMint ? `?mint=${encodeURIComponent(extraMint)}` : "";
    fetch(`/api/payments/${payment.id}/tokens${q}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({})) as { tokens?: TokenListItem[]; error?: { code: string } };
        if (cancelled) return;
        if (!r.ok) { setTokens([]); setTokenError(errorCopy(d.error?.code)); return; }
        const list = d.tokens ?? [];
        setTokens(list); setTokenError(null);
        setSelectedMint((cur) => cur ?? defaultMint(list));
        if (extraMint && list.some((t) => t.mint === extraMint)) { setSelectedMint(extraMint); setChoosing(true); }
      })
      .catch(() => { if (!cancelled) { setTokens([]); setTokenError("We couldn't load tokens. Check your connection and try again."); } });
    return () => { cancelled = true; };
  }, [payment.id, reloadKey, extraMint]);

  
  const canSimulate = payment.payoutsDemo || payment.rate.source === "demo:fixed-rate";
  async function simulate() {
    if (simBusy) return;
    setSimBusy(true);
    try {
      const r = await fetch(`/api/payments/${payment.id}/simulate`, { method: "POST" });
      const d = await r.json().catch(() => ({})) as { id?: string; error?: { code: string } };
      if (!r.ok || !d.id) { setTokenError(errorCopy(d.error?.code)); setSimBusy(false); return; }
      router.replace(`/pay/${d.id}`);
    } catch { setTokenError("We couldn't simulate the payment. Try again."); setSimBusy(false); }
  }

  const selected = useMemo(() => tokens?.find((t) => t.mint === selectedMint) ?? null, [tokens, selectedMint]);
  const view = checkoutView({
    status, tokensLoaded: tokens !== null, selectedMint: selected ? selected.mint : null, choosing,
    pendingMint: pending?.inputMint ?? null,
  });
  const payUrl = origin && selected ? solanaPayUrl(origin, payment.id, selected.mint) : null;
  const now = useNow(view === "scan" || view === "approve");

  // QR for the solana: URL (rendered locally, nothing leaves the page)
  useEffect(() => {
    if (!payUrl) return;
    let cancelled = false;
    QRCode.toDataURL(payUrl, { width: 480, margin: 1, errorCorrectionLevel: "M", color: { dark: "#0e1220", light: "#ffffff" } })
      .then((data) => { if (!cancelled) setQr({ url: payUrl, data }); })
      .catch(() => { /* the deep-link button still works */ });
    return () => { cancelled = true; };
  }, [payUrl]);

  // Follow the payment: the wallet submits on its own, the server finds it by reference
  const poll = shouldPoll(view);
  useEffect(() => {
    if (!poll) return;
    let stopped = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/payments/${payment.id}/status`, { cache: "no-store" });
        const d = await r.json() as StatusBody;
        if (stopped || !r.ok) return;
        if (d.signature) setSignature(d.signature);
        setFailCode(d.error?.code ?? null);
        setPending(d.pending ?? null);
        setStatus(d.status);
      } catch { /* keep polling */ }
    };
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => { stopped = true; clearInterval(id); };
  }, [poll, payment.id]);

  const pickToken = useCallback((t: TokenListItem) => {
    if (t.verdict === "stop") return;
    setSelectedMint(t.mint); setChoosing(false); setPending(null);
  }, []);

  const addMint = useCallback(() => {
    const m = mintInput.trim();
    if (m.length >= 32 && m.length <= 44) { setTokens(null); setExtraMint(m); }
  }, [mintInput]);

  // After a verified payment to a bank-settled merchant, follow the naira payout until it lands.
  const payoutDone = payout?.status === "COMPLETED" || payout?.status === "ERROR";
  useEffect(() => {
    if (status !== "confirmed" || !payment.settlesToBank || payoutDone) return;
    let live = true;
    const tick = async () => {
      try {
        const r = (await (await fetch(`/api/payments/${payment.id}/payout`, { cache: "no-store" })).json()) as { payout?: PublicPayout | null };
        if (live && r.payout) setPayout(r.payout);
      } catch { /* keep polling */ }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => { live = false; clearInterval(t); };
  }, [status, payment.id, payment.settlesToBank, payoutDone]);

  const solscan = isOnChainSignature(signature) ? `https://solscan.io/tx/${signature}${cluster !== "mainnet" ? "?cluster=devnet" : ""}` : null;

  // ── Confirmed (only after server-side verifyPayment) ───────────────────
  if (status === "confirmed") {
    return (
      <AppShell cluster={cluster}>
        {payment.settlesToBank && payment.payoutsDemo && <div style={{ marginBottom: 12 }}><DemoBadge text="Demo: the shop's naira payout is simulated" /></div>}
        <div className={`${s.card} ${s.cardFlush}`}>
          <div className={s.success}>
            <div className={s.check} aria-hidden>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <p className={s.eyebrow}>Paid ✓</p>
            <div className={s.successAmount}>{fiat}</div>
            <p className={s.muted}>{payment.settlesToBank ? `${merchantName} has been paid.` : `${merchantName} received ${usdc} USDC.`}</p>
          </div>
          <div className={s.section}>
            {payment.settlesToBank && (
              <ol className={s.timeline} style={{ marginTop: 0, marginBottom: 18 }} aria-label="Payment progress">
                <li className={`${s.tlItem} ${s.tlDone}`}><span className={s.tlDot}>✓</span>Approved in your wallet</li>
                <li className={`${s.tlItem} ${s.tlDone}`}><span className={s.tlDot}>✓</span>Paid on Solana</li>
                <li className={`${s.tlItem} ${payout?.status === "COMPLETED" ? s.tlDone : s.tlActive}`}>
                  <span className={s.tlDot}>{payout?.status === "COMPLETED" ? "✓" : ""}</span>
                  <span>{payoutStepLabel({ settlesToBank: true, demo: payment.payoutsDemo || payout?.demo })}{(payment.payoutsDemo || payout?.demo) && <span className={s.small} style={{ display: "block" }}>Demo: payout simulated, no real naira moved</span>}</span>
                </li>
              </ol>
            )}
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

  const step = viewStep(view);
  const linkLeft = countdown(payment.expiresAt, now);
  const quoteLeft = pending ? countdown(pending.quoteExpiresAt, now) : null;
  const failedVerify = view === "failed" && failCode === "VERIFY_MISMATCH";
  const copy = describePayment({ settlesToBank: payment.settlesToBank, demo: payment.payoutsDemo, fiat, usdc });
  const symbol = selected ? (sanitizeTokenString(selected.symbol, 10) || "?") : "";
  const estimate = selected?.estimateAtomic ? formatUnits(BigInt(selected.estimateAtomic), selected.decimals, 6) : null;
  const isUsdc = symbol === "USDC";

  return (
    <AppShell cluster={cluster}>
      {payment.settlesToBank && payment.payoutsDemo && <div style={{ marginBottom: 12 }}><DemoBadge text="Demo: the shop's naira payout is simulated" /></div>}
      <div className={`${s.card} ${s.cardFlush}`}>
        {/* Amount hero */}
        <div className={s.hero}>
          <span className={s.merchant}><span className={s.merchantAvatar} aria-hidden>{initials}</span>{merchantName}</span>
          <div className={s.amount}>{fiat}</div>
          <div className={s.amountSub}>{copy.youPay}</div>
          <div className={s.amountSub} style={{ fontSize: 13 }}>{copy.shopGets}</div>
          <details className={s.usdcHelp}><summary>What is USDC?</summary>A digital dollar. We swap your token to it for you, inside the same payment.</details>
          <div className={s.rateLine}>
            {payment.rate.source === "demo:fixed-rate" ? "Demo rate" : "Live rate"}: 1 USDC = {rate} ·{" "}
            {payment.rate.source !== "demo:fixed-rate" && <a href="https://www.coingecko.com/en/api?utm_source=anypay-ng&utm_medium=referral" target="_blank" rel="noopener noreferrer">Data by CoinGecko API</a>}
          </div>
        </div>

        <div className={s.steps} aria-hidden>
          {STEP_LABELS.map((l, i) => <span key={l} className={`${s.step} ${i <= step ? s.stepOn : ""}`} />)}
        </div>
        <p className={s.stepLabel}>Step {step + 1} of {STEP_LABELS.length} · {STEP_LABELS[step]}</p>

        <div className={s.section}>
          {view === "loading" && (
            <div className={s.tokenList} aria-busy="true" aria-label="Loading tokens">
              <div className={s.skeleton} /><div className={s.skeleton} /><div className={s.skeleton} />
            </div>
          )}

          {/* Choose a token */}
          {view === "choose" && (
            <div>
              <div className={s.listHead}><h2 className={s.h2}>Pay with</h2></div>
              <p className={s.small} style={{ marginBottom: 10 }}>No wallet connection needed. Pick a token, then scan with your wallet app.</p>
              {tokenError && (
                <div className={`${s.notice} ${s.noticeError}`} role="alert" style={{ marginTop: 0, alignItems: "center", justifyContent: "space-between" }}>
                  <span>{tokenError}</span>
                  <button type="button" className={s.btnText} onClick={() => { setTokens(null); setReloadKey((k) => k + 1); }}>Retry</button>
                </div>
              )}
              <div className={s.tokenList}>
                {(tokens ?? []).map((t) => (
                  <TokenRow key={t.mint} token={t} fiat={fiat} selected={t.mint === selectedMint} onSelect={pickToken} />
                ))}
              </div>
              <form className={s.copyRow} style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); addMint(); }}>
                <input className={`${s.input} ${s.mono}`} placeholder="Other token: paste mint" value={mintInput}
                  onChange={(e) => setMintInput(e.target.value)} aria-label="Token mint address" maxLength={44} />
                <button type="submit" className={`${s.btn} ${s.btnGhost} ${s.btnAuto}`}>Check</button>
              </form>
              {canSimulate && (
                <p style={{ marginTop: 16 }}>
                  <button type="button" className={`${s.btn} ${s.btnGhost}`} onClick={simulate} disabled={simBusy}>
                    {simBusy ? "Simulating…" : "Simulate payment (Demo)"}
                  </button>
                </p>
              )}
              <Attribution />
            </div>
          )}

          {/* Scan, or approve once the wallet has the tx */}
          {(view === "scan" || view === "approve") && selected && payUrl && (
            <div>
              <div className={s.reviewHead}>
                <TokenLogo url={selected.logoUrl} symbol={symbol} size={44} />
                <div style={{ flex: 1 }}>
                  <p className={s.small}>Paying with</p>
                  <h2 className={s.h2}>{symbol}</h2>
                </div>
                <button type="button" className={s.btnText} onClick={() => setChoosing(true)}>Change token</button>
              </div>

              {view === "approve" && pending && quoteLeft ? (
                <div className={s.status} aria-live="polite" style={{ marginBottom: 14 }}>
                  <span className={s.spinner} />
                  <div>
                    <p className={s.statusTitle}>Approve in your wallet</p>
                    <p className={s.small}>
                      Your wallet is showing {formatUnits(BigInt(pending.payAmountAtomic), pending.decimals, 6)} {sanitizeTokenString(pending.symbol, 10)}.{" "}
                      {quoteLeft.expired ? "This quote ran out. Scan again for a fresh one." : `Quote valid for ${quoteLeft.label}.`}
                    </p>
                  </div>
                </div>
              ) : (
                <p className={s.muted} style={{ fontSize: 14, marginBottom: 14 }}>
                  {mobile ? "Tap below to open your wallet app." : "Scan with Phantom, Solflare or any Solana Pay wallet."}{" "}
                  Nothing to connect. You approve one payment for the exact amount, right in your wallet.
                </p>
              )}

              {(!mobile || showQr) && qr?.url === payUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- local data: URL, nothing to optimise
                <img src={qr.data} alt={`Solana Pay QR code: pay ${fiat} with ${symbol}`} width={240} height={240} className={s.qr} />
              )}

              <div className={s.btnRow}>
                <a href={payUrl} className={`${s.btn} ${mobile ? s.btnPrimary : s.btnGhost}`}>
                  {mobile ? "Open in wallet" : "On your phone? Open in wallet"}
                </a>
                {mobile && !showQr && (
                  <button type="button" className={`${s.btn} ${s.btnGhost}`} onClick={() => setShowQr(true)}>Show QR code instead</button>
                )}
              </div>

              <div className={s.lines} style={{ marginTop: 16 }}>
                <div className={`${s.line} ${s.lineStrong}`}>
                  <span className={s.lineLabel}>You pay</span>
                  <span className={s.lineValue}>{isUsdc ? `${usdc} USDC` : estimate ? `≈ ${estimate} ${symbol}` : "Shown in your wallet"}</span>
                </div>
                <div className={s.line}><span className={s.lineLabel}>The shop receives</span><span className={s.lineValue}>{copy.shopRow}</span></div>
                <div className={s.line}><span className={s.lineLabel}>Network fee</span><span className={s.lineValue}>A tiny amount of SOL</span></div>
                {!isUsdc && <div className={s.line}><span className={s.lineLabel}>Extra USDC</span><span className={s.lineValue}>Stays in your wallet</span></div>}
                <div className={s.line}>
                  <span className={s.lineLabel}>Link valid for</span>
                  <span className={`${s.timer} ${linkLeft.left < 60 ? s.timerLow : ""}`}>{linkLeft.label}</span>
                </div>
              </div>
              {!isUsdc && (
                <p className={s.small} style={{ marginTop: 8 }}>
                  Estimate from CoinGecko prices. The exact amount is fixed when you scan and shown in your wallet before you approve.{" "}
                  <button type="button" className={s.btnText} onClick={() => setReloadKey((k) => k + 1)}>Refresh estimate</button>
                </p>
              )}
            </div>
          )}

          {/* Confirming: the wallet submitted, the server found it by reference */}
          {view === "confirming" && (
            <div aria-live="polite">
              <div className={s.status}>
                <span className={s.spinner} />
                <div>
                  <p className={s.statusTitle}>Confirming on Solana…</p>
                  <p className={s.small}>This usually takes a few seconds. You can keep this page open.</p>
                </div>
              </div>
              <ol className={s.timeline}>
                <li className={`${s.tlItem} ${s.tlDone}`}><span className={s.tlDot}>✓</span>Approved in your wallet</li>
                <li className={`${s.tlItem} ${s.tlDone}`}><span className={s.tlDot}>✓</span>Found on Solana</li>
                <li className={`${s.tlItem} ${s.tlActive}`}><span className={s.tlDot} />Checking the merchant got {usdc} USDC</li>
                {payment.settlesToBank && <li className={s.tlItem}><span className={s.tlDot} />{payoutStepLabel({ settlesToBank: true, demo: payment.payoutsDemo })}</li>}
              </ol>
            </div>
          )}

          {/* Failed */}
          {view === "failed" && (
            <div className={`${s.notice} ${failedVerify ? s.noticeWarn : s.noticeError}`} role="alert" style={{ marginTop: 0, marginBottom: 16, flexDirection: "column" }}>
              <span className={s.noticeTitle}>Payment didn&apos;t go through</span>
              <span>{errorCopy(failCode ?? "NOT_LANDED")}{failedVerify ? ` Reference ${payment.id.slice(0, 8)}.` : ""}</span>
              {!failedVerify && (
                <button type="button" className={`${s.btn} ${s.btnGhost}`} style={{ height: 42, marginTop: 6 }}
                  onClick={() => { setStatus("created"); setFailCode(null); setPending(null); }}>Try again</button>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function TokenRow({ token, fiat, selected, onSelect }: {
  token: TokenListItem; fiat: string; selected: boolean; onSelect: (t: TokenListItem) => void;
}) {
  const symbol = sanitizeTokenString(token.symbol, 10) || "?";
  const name   = sanitizeTokenString(token.name, 28);
  const v = verdictDisplay({ verdict: token.verdict, stops: token.stops, cautions: token.cautions, symbol, fiat });
  const canPay = v.tone !== "stop";
  const est = token.estimateAtomic ? formatUnits(BigInt(token.estimateAtomic), token.decimals, 4) : null;

  return (
    <button type="button" onClick={() => canPay && onSelect(token)} disabled={!canPay}
      className={`${s.token} ${!canPay ? s.tokenDisabled : ""} ${selected ? s.tokenSelected : ""}`}
      aria-pressed={selected} aria-label={`${symbol}: ${v.badge}${v.line ? `. ${v.line}` : ""}`}>
      <TokenLogo url={token.logoUrl} symbol={symbol} />
      <div className={s.tokenMain}>
        <div className={s.tokenSym}>{symbol}<span className={`${s.badge} ${TONE_CLASS[v.tone]}`}>{v.badge}</span></div>
        <div className={s.tokenName}>{name}</div>
        {v.line && <div className={s.tokenLine}>{v.line}</div>}
      </div>
      <div className={s.tokenRight}>
        {est && <div className={s.tokenBal}>{symbol === "USDC" ? est : `≈ ${est}`}</div>}
        {est && <div className={s.tokenUsd}>{symbol}</div>}
      </div>
      {canPay ? <svg className={s.chev} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}
    </button>
  );
}
