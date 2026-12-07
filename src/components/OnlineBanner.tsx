"use client";
import { useEffect, useReducer } from "react";
import { onlineReducer } from "@/lib/ui/poll";

/** Shown only while the browser is offline. */
export function OnlineBanner() {
  const [online, dispatch] = useReducer(onlineReducer, true);
  useEffect(() => {
    const on = () => dispatch("online"), off = () => dispatch("offline");
    if (!navigator.onLine) off();
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  if (online) return null;
  return <div role="status" style={{ background: "#fff4d6", color: "#7a4a00", fontWeight: 650, fontSize: 14, padding: "10px 14px", borderRadius: 14 }}>You&apos;re offline. We&apos;ll update when you&apos;re back.</div>;
}
