"use client";
import { useEffect, useRef } from "react";
import { nextDelay } from "./poll";

/**
 * Calls `fn` now and then every `baseMs`. Backs off (cap `maxMs`) while `fn` throws or returns false,
 * pauses while the tab is hidden, and runs straight away when the tab or network comes back.
 */
export function usePoll(fn: () => Promise<boolean | void>, { baseMs, maxMs = 30_000, enabled = true }: { baseMs: number; maxMs?: number; enabled?: boolean }) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!enabled) return;
    let live = true, failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      if (!live) return;
      if (document.hidden) { timer = setTimeout(run, baseMs); return; }
      try { failures = (await ref.current()) === false ? failures + 1 : 0; } catch { failures += 1; }
      if (live) timer = setTimeout(run, nextDelay(failures, baseMs, maxMs));
    };
    const wake = () => { if (!document.hidden) { failures = 0; void run(); } };
    timer = setTimeout(run, 0);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => { live = false; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
  }, [baseMs, maxMs, enabled]);
}
