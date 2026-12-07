/** Delay before the next poll: base after success, doubling per consecutive failure, capped. */
export function nextDelay(failures: number, base: number, max = 30_000): number {
  if (failures <= 0) return base;
  return Math.min(max, base * 2 ** Math.min(failures, 10));
}

/** Pure online/offline state: the banner shows only after the browser reports offline. */
export function onlineReducer(_: boolean, ev: "online" | "offline"): boolean { return ev === "online"; }
