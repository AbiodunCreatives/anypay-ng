"use client";
import { useCallback, useState } from "react";
import { usePoll } from "@/lib/ui/usePoll";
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
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const load = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/merchant/summary", { cache: "no-store" });
      if (res.status === 401) { router.replace("/merchant/signin"); return true; }
      if (!res.ok) throw new Error("bad");
      setData((await res.json()) as Summary);
      setUpdatedAt(Date.now());
      setError(false);
      return true;
    } catch { setError(true); return false; }
  }, [router]);

  usePoll(load, { baseMs: pollMs });

  return { data, error, updatedAt, reload: load };
}
