"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PublicMerchant } from "@/lib/merchants/types";
import type { PaymentRowData } from "@/lib/merchants/summary";

export type Summary = {
  merchant: PublicMerchant; demo: boolean; demoPayouts: boolean;
  payments: PaymentRowData[]; receivedToday: number; countToday: number; inTransit: number; needsAttention: number;
};

/** Loads the signed-in merchant + payments and refreshes every few seconds. Sends signed-out users to sign up. */
export function useSummary(pollMs = 5000) {
  const router = useRouter();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/merchant/summary", { cache: "no-store" });
      if (res.status === 401) { router.replace("/merchant/signup"); return; }
      if (!res.ok) throw new Error("bad");
      setData((await res.json()) as Summary);
      setError(false);
    } catch { setError(true); }
  }, [router]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, pollMs);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load, pollMs]);

  return { data, error, reload: load };
}
