/** Pure contact validation: an email or a Nigerian mobile number. Safe on the client. */
export type Contact = { kind: "email" | "phone"; value: string };

export function parseContact(raw: string): Contact | null {
  const t = raw.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) && t.length <= 120) return { kind: "email", value: t.toLowerCase() };
  const digits = t.replace(/[\s\-()]/g, "");
  const m = /^(?:\+234|234|0)([789][01]\d{8})$/.exec(digits);
  if (m) return { kind: "phone", value: `0${m[1]}` };
  return null;
}

export function validBusinessName(raw: string): string | null {
  const t = raw.trim().replace(/\s+/g, " ");
  return t.length >= 2 && t.length <= 60 ? t : null;
}

export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "AP";
}
