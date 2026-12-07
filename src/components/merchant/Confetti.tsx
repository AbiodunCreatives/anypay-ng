import m from "./merchant.module.css";

const DOTS: [number, number, string][] = [
  [12, 14, "#c6f36b"], [82, 10, "#ffb3c1"], [24, 38, "#ffd2bd"], [90, 34, "#c6f36b"], [8, 62, "#e0d9ff"],
  [70, 22, "#ffb877"], [50, 6, "#e0d9ff"], [94, 62, "#ffb3c1"], [36, 18, "#0c0d10"], [62, 44, "#c6f36b"],
];
export function Confetti() {
  return <div className={m.confetti} aria-hidden>{DOTS.map(([x, y, c], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%`, background: c, width: 6 + (i % 3) * 3, height: 6 + (i % 3) * 3 }} />)}</div>;
}
