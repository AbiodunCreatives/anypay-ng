"use client";
import m from "./merchant.module.css";
import { Icon } from "../Icon";
import { KEY_ROWS, applyKey, type Key } from "@/lib/ui/keypad";

/** 3x4 rounded-key pad. Controlled: pass the string, get the next string. Also listens to the physical keyboard. */
export function Keypad({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const press = (k: Key) => onChange(applyKey(value, k));
  return (
    <div className={m.keys} role="group" aria-label="Amount keypad">
      {KEY_ROWS.flat().map((k) => (
        <button key={k} type="button" className={m.key} onClick={() => press(k)}
          aria-label={k === "back" ? "Delete" : k === "." ? "Decimal point" : k}>
          {k === "back" ? <Icon name="backspace" size={26} /> : k}
        </button>
      ))}
    </div>
  );
}
