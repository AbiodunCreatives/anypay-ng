import "server-only";
import { randomInt } from "node:crypto";
import type { CodeSender } from "./service";

/**
 * Real OTP sender via Resend (https://resend.com).
 * Needs RESEND_API_KEY and a RESEND_FROM address on a domain verified in Resend.
 * Without a key, sending fails with EMAIL_NOT_CONFIGURED (there is no fixed or fallback code).
 */
export function makeEmailSender(): CodeSender {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM ?? "Rempa <noreply@rempa.app>";

  if (!apiKey) {
    return { async send() { console.error("[auth] RESEND_API_KEY is not set: sign-in codes can't be sent"); throw new Error("EMAIL_NOT_CONFIGURED"); } };
  }

  return {
    async send(contact: string): Promise<{ code: string }> {
      const code = String(randomInt(100000, 1000000));

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [contact],
          subject: `${code} is your Rempa code`,
          html: `
            <div style="font-family:sans-serif;max-width:420px;margin:0 auto;padding:32px 24px">
              <p style="font-size:28px;font-weight:700;letter-spacing:-0.5px;margin:0 0 8px">Rempa</p>
              <p style="color:#555;margin:0 0 32px">Your sign-in code</p>
              <p style="font-size:48px;font-weight:800;letter-spacing:0.15em;margin:0 0 24px;color:#0c0d10">${code}</p>
              <p style="color:#777;font-size:14px;margin:0">This code expires in 10 minutes. If you didn't request it, ignore this email.</p>
            </div>
          `,
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText);
        console.error("[auth] Resend rejected the sign-in email", res.status, text.slice(0, 300));
        throw new Error("EMAIL_SEND_FAILED");
      }

      return { code };
    },
  };
}
