"use client";
import { useState, useEffect, useCallback } from "react";
import QRCode from "qrcode";
import type { PublicPayment } from "@/lib/payments/types";
import type { TokenListItem } from "@/lib/payments/service";
import { DemoBadge } from "@/components/merchant/MerchantFrame";
import { payoutStepLabel } from "@/lib/checkout/copy";
import { AppShell } from "@/components/AppShell";
import { Attribution } from "@/components/Attribution";
import { TokenLogo } from "@/components/TokenLogo";
import { formatUnits } from "@/lib/money/units";
import {
  checkoutView, stepIndex as viewStep, shouldPoll, countdown, isMobileUserAgent, STEP_LABELS,
} from "@/lib/checkout/flow";
import s from "@/components/ui.module.css";

type Props = { payment: PublicPayment; merchantName: string };

const POLL_MS = 3000;

function formatFiat(amount: string, currency: string) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 0,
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

export function CheckoutClient({ payment, merchantName }: Props) {
  const [tokens, setTokens]             = useState<TokenListItem[] | null>(null);
  const [tokenError, setTokenError]     = useState<string | null>(null);
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [choosing, setChoosing]         = useState(false);
  const [orderCreating, setOrderCreating] = useState(false);
  const [orderError, setOrderError]     = useState<string | null>(null);
  const [status, setStatus]             = useState<string>(payment.status);
  const [order, setOrder]               = useState(payment.order ?? null);
  const [payoutStatus, setPayoutStatus] = useState<string | null>(null);
  const [qrData, setQrData]             = useState<string | null>(null);
  const [mobile, setMobile]             = useState(false);

  const fiat = formatFiat(payment.fiatAmount, payment.fiatCurrency);
  const initials = merchantName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  useEffect(() => {
    setMobile(isMobileUserAgent(navigator.userAgent));
  }, []);

  // Load token list from PAJ
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/payments/${payment.id}/tokens`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({})) as { tokens?: TokenListItem[]; error?: { code: string } };
        if (cancelled) return;
        if (!r.ok) { setTokens([]); setTokenError("Could not load tokens. Check your connection and try again."); return; }
        setTokens(d.tokens ?? []);
        setTokenError(null);
      })
      .catch(() => { if (!cancelled) { setTokens([]); setTokenError("Could not load tokens. Check your connection and try again."); } });
    return () => { cancelled = true; };
  }, [payment.id]);

  // Create PAJ offramp order when buyer selects a token
  const selectToken = useCallback(async (token: TokenListItem) => {
    setSelectedMint(token.mint);
    setChoosing(false);
    setOrderError(null);
    setOrderCreating(true);
    try {
      const res = await fetch(`/api/payments/${payment.id}/order`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint: token.mint }),
      });
      const data = await res.json() as { order?: { depositAddress: string; tokenAmount: string; decimals: number; symbol: string; logoUrl?: string }; error?: { code: string } };
      if (!res.ok || !data.order) {
        setOrderError(data.error?.code === "ALREADY_PAID" ? "This payment was already completed." : "Could not create order. Try a different token or try again.");
        setOrderCreating(false);
        return;
      }
      setOrder(data.order as typeof order);
      setStatus("awaiting_payment");
    } catch {
      setOrderError("Network error. Check your connection and try again.");
    } finally {
      setOrderCreating(false);
    }
  }, [payment.id]);

  // Build solana: QR URI from the deposit address
  const depositAddress = order?.depositAddress;
  const tokenAmount = order?.tokenAmount;
  const decimals = order?.decimals ?? 6;

  useEffect(() => {
    if (!depositAddress) { setQrData(null); return; }
    // Build a Solana Pay transfer request URI with explicit token amount
    // solana:<address>?amount=<amount>&spl-token=<mint>&label=<merchant>&message=<payment>
    const mint = order?.mint;
    const humanAmount = tokenAmount ? (Number(tokenAmount) / 10 ** decimals).toFixed(decimals) : undefined;
    const uri = mint
      ? `solana:${depositAddress}?amount=${humanAmount}&spl-token=${mint}&label=${encodeURIComponent(merchantName)}&message=${encodeURIComponent("Payment " + payment.id.slice(0, 8))}`
      : `solana:${depositAddress}`;

    let cancelled = false;
    QRCode.toDataURL(uri, { width: 480, margin: 1, errorCorrectionLevel: "M", color: { dark: "#0e1220", light: "#ffffff" } })
      .then((data) => { if (!cancelled) setQrData(data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [depositAddress, tokenAmount, decimals, order?.mint, merchantName, payment.id]);

  // Poll status while waiting for PAJ to confirm
  const view = checkoutView({
    status,
    tokensLoaded: tokens !== null,
    selectedMint,
    choosing,
    orderReady: !!order,
    orderCreating,
  });
  const poll = shouldPoll(view);

  useEffect(() => {
    if (!poll) return;
    let stopped = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/payments/${payment.id}/status`, { cache: "no-store" });
        const d = await r.json() as { status: string; order?: typeof order };
        if (stopped || !r.ok) return;
        setStatus(d.status);
        if (d.order) setOrder(d.order);
      } catch { /* keep polling */ }
    };
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => { stopped = true; clearInterval(id); };
  }, [poll, payment.id]);

  // After confirmed, follow naira payout
  useEffect(() => {
    if (status !== "confirmed") return;
    let live = true;
    const tick = async () => {
      try {
        const r = await fetch(`/api/payments/${payment.id}/payout`, { cache: "no-store" });
        const d = await r.json() as { payout?: { status: string } | null };
        if (live && d.payout) setPayoutStatus(d.payout.status);
      } catch { /* keep polling */ }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => { live = false; clearInterval(t); };
  }, [status, payment.id]);

  const now = useNow(view === "scan" || view === "awaiting");
  const step = viewStep(view);
  const linkLeft = countdown(payment.expiresAt, now);

  const selectedToken = tokens?.find((t) => t.mint === selectedMint) ?? null;
  const humanAmount = order ? (Number(order.tokenAmount) / 10 ** (order.decimals)).toFixed(Math.min(order.decimals, 6)) : null;

  // ── Confirmed ──────────────────────────────────────────────────────────────
  if (status === "confirmed") {
    return (
      <AppShell>
        {payment.payoutsDemo && <div style={{ marginBottom: 12 }}><DemoBadge text="Demo: the naira payout is simulated" /></div>}
        <div className={`${s.card} ${s.cardFlush}`}>
          <div className={s.success}>
            <div className={s.check} aria-hidden>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <p className={s.eyebrow}>Paid ✓</p>
            <div className={s.successAmount}>{fiat}</div>
            <p className={s.muted}>{merchantName} has been paid.</p>
          </div>
          <div className={s.section}>
            {payment.settlesToBank && (
              <ol className={s.timeline} style={{ marginTop: 0, marginBottom: 18 }} aria-label="Payment progress">
                <li className={`${s.tlItem} ${s.tlDone}`}><span className={s.tlDot}>✓</span>Tokens received</li>
                <li className={`${s.tlItem} ${payoutStatus === "COMPLETED" ? s.tlDone : s.tlActive}`}>
                  <span className={s.tlDot}>{payoutStatus === "COMPLETED" ? "✓" : ""}</span>
                  <span>
                    {payoutStepLabel({ settlesToBank: true, demo: payment.payoutsDemo })}
                    {payment.payoutsDemo && <span className={s.small} style={{ display: "block" }}>Demo: payout simulated, no real naira moved</span>}
                  </span>
                </li>
              </ol>
            )}
            <div className={s.lines}>
              <div className={s.line}><span className={s.lineLabel}>Merchant</span><span className={s.lineValue}>{merchantName}</span></div>
              <div className={s.line}><span className={s.lineLabel}>Amount</span><span className={s.lineValue}>{fiat}</span></div>
              {selectedToken && <div className={s.line}><span className={s.lineLabel}>Paid with</span><span className={s.lineValue}>{selectedToken.symbol}</span></div>}
            </div>
            <Attribution />
          </div>
        </div>
      </AppShell>
    );
  }

  // ── Expired ────────────────────────────────────────────────────────────────
  if (status === "expired") {
    return (
      <AppShell>
        <div className={`${s.card} ${s.empty}`}>
          <div className={s.emptyIcon} aria-hidden>⏳</div>
          <h1 className={s.h2}>This payment link has expired</h1>
          <p className={s.muted} style={{ marginTop: 6 }}>Ask {merchantName} for a new one. Nothing was charged.</p>
        </div>
      </AppShell>
    );
  }

  // ── Failed ─────────────────────────────────────────────────────────────────
  if (status === "failed") {
    return (
      <AppShell>
        <div className={`${s.card} ${s.empty}`}>
          <div className={s.emptyIcon} aria-hidden>⚠️</div>
          <h1 className={s.h2}>Payment could not be processed</h1>
          <p className={s.muted} style={{ marginTop: 6 }}>Contact {merchantName} and quote reference {payment.id.slice(0, 8)}.</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      {payment.payoutsDemo && <div style={{ marginBottom: 12 }}><DemoBadge text="Demo: the naira payout is simulated" /></div>}
      <div className={`${s.card} ${s.cardFlush}`}>
        {/* Amount hero */}
        <div className={s.hero}>
          <span className={s.merchant}>
            <span className={s.merchantAvatar} aria-hidden>{initials}</span>
            {merchantName}
          </span>
          <div className={s.amount}>{fiat}</div>
          {payment.note && <p className={s.muted} style={{ fontSize: 14 }}>{payment.note}</p>}
          {payment.rate && (
            <div className={s.rateLine}>
              Estimated rate: 1 USD ≈ ₦{payment.rate.fiatPerUsdc}
              {payment.rate.source === "paj:/pub/v2/rate" ? " · Via PAJ" : " · Demo"}
            </div>
          )}
        </div>

        <div className={s.steps} aria-hidden>
          {STEP_LABELS.map((l, i) => <span key={l} className={`${s.step} ${i <= step ? s.stepOn : ""}`} />)}
        </div>
        <p className={s.stepLabel}>Step {step + 1} of {STEP_LABELS.length} · {STEP_LABELS[step]}</p>

        <div className={s.section}>
          {/* Loading token list */}
          {view === "loading" && (
            <div className={s.tokenList} aria-busy="true" aria-label="Loading tokens">
              <div className={s.skeleton} /><div className={s.skeleton} /><div className={s.skeleton} />
            </div>
          )}

          {/* Choose a token */}
          {view === "choose" && (
            <div>
              <div className={s.listHead}><h2 className={s.h2}>Pay with</h2></div>
              <p className={s.small} style={{ marginBottom: 10 }}>
                Pick a token. No wallet connection needed — just send from your wallet app.
              </p>
              {tokenError && (
                <div className={`${s.notice} ${s.noticeError}`} role="alert" style={{ marginTop: 0 }}>
                  <span>{tokenError}</span>
                </div>
              )}
              {orderError && (
                <div className={`${s.notice} ${s.noticeError}`} role="alert" style={{ marginTop: 0 }}>
                  <span>{orderError}</span>
                </div>
              )}
              <div className={s.tokenList}>
                {(tokens ?? []).map((t) => (
                  <TokenRow key={t.mint} token={t} onSelect={selectToken} selected={t.mint === selectedMint} />
                ))}
              </div>
              <Attribution />
            </div>
          )}

          {/* Creating PAJ order */}
          {view === "creating" && (
            <div className={s.status} aria-live="polite">
              <span className={s.spinner} />
              <div>
                <p className={s.statusTitle}>Preparing your payment…</p>
                <p className={s.small}>Getting the exact amount to send. Takes a moment.</p>
              </div>
            </div>
          )}

          {/* Scan QR — exact amount now known */}
          {(view === "scan" || view === "awaiting") && order && (
            <div>
              <div className={s.reviewHead}>
                <TokenLogo url={order.logoUrl ?? null} symbol={order.symbol} size={44} />
                <div style={{ flex: 1 }}>
                  <p className={s.small}>Paying with</p>
                  <h2 className={s.h2}>{order.symbol}</h2>
                </div>
                <button type="button" className={s.btnText} onClick={() => { setChoosing(true); setOrder(null); setSelectedMint(null); }}>
                  Change token
                </button>
              </div>

              {view === "awaiting" ? (
                <div className={s.status} aria-live="polite" style={{ marginBottom: 14 }}>
                  <span className={s.spinner} />
                  <div>
                    <p className={s.statusTitle}>Waiting for your payment…</p>
                    <p className={s.small}>Send exactly {humanAmount} {order.symbol} to the address below. PAJ will convert and pay the merchant in naira.</p>
                  </div>
                </div>
              ) : (
                <p className={s.muted} style={{ fontSize: 14, marginBottom: 14 }}>
                  {mobile
                    ? "Tap below to open your wallet app and send."
                    : "Scan with any Solana wallet (Phantom, Solflare, etc.) and send the exact amount shown."
                  }
                </p>
              )}

              {qrData && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrData} alt={`Pay ${fiat} with ${order.symbol}`} width={240} height={240} className={s.qr} />
              )}

              {depositAddress && (
                <div className={s.btnRow}>
                  <a
                    href={`solana:${depositAddress}?amount=${humanAmount}&spl-token=${order.mint}`}
                    className={`${s.btn} ${mobile ? s.btnPrimary : s.btnGhost}`}
                  >
                    {mobile ? "Open in wallet" : "Open in wallet app"}
                  </a>
                </div>
              )}

              <div className={s.lines} style={{ marginTop: 16 }}>
                <div className={`${s.line} ${s.lineStrong}`}>
                  <span className={s.lineLabel}>You send exactly</span>
                  <span className={s.lineValue}>{humanAmount} {order.symbol}</span>
                </div>
                <div className={s.line}>
                  <span className={s.lineLabel}>Merchant receives</span>
                  <span className={s.lineValue}>{fiat} to their bank</span>
                </div>
                <div className={s.line}>
                  <span className={s.lineLabel}>Send to address</span>
                  <span className={`${s.lineValue} ${s.mono}`} style={{ fontSize: 11, wordBreak: "break-all" }}>
                    {order.depositAddress}
                  </span>
                </div>
                <div className={s.line}>
                  <span className={s.lineLabel}>Link expires in</span>
                  <span className={`${s.timer} ${linkLeft.left < 60 ? s.timerLow : ""}`}>{linkLeft.label}</span>
                </div>
              </div>

              <div className={`${s.notice} ${s.noticeWarn}`} style={{ marginTop: 12 }}>
                <span>⚠ Send <strong>exactly {humanAmount} {order.symbol}</strong>. Sending a different amount or token will not pay this order.</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function TokenRow({ token, selected, onSelect }: {
  token: TokenListItem;
  selected: boolean;
  onSelect: (t: TokenListItem) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(token)}
      className={`${s.token} ${selected ? s.tokenSelected : ""}`}
      aria-pressed={selected}
      aria-label={token.symbol}
    >
      <TokenLogo url={token.logoUrl} symbol={token.symbol} />
      <div className={s.tokenMain}>
        <div className={s.tokenSym}>{token.symbol}</div>
        <div className={s.tokenName}>{token.name}</div>
      </div>
      <svg className={s.chev} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
