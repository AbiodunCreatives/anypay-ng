import "server-only";
import type { CodeSender } from "./service";

/**
 * Real OTP sender via Resend (https://resend.com).
 * Set RESEND_API_KEY in env to activate. RESEND_FROM defaults to "Rempa <noreply@rempa.app>".
 * Falls back to mockCodeSender if RESEND_API_KEY is not set.
 */
export function makeEmailSender(): CodeSender {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM ?? "Rempa <noreply@rempa.app>";

  if (!apiKey) {
    // No key — return mock so the app still starts; the UI will show the demo hint
    return { demo: true, async send() { return { code: "123456" }; } };
  }

  return {
    demo: false,
    async send(contact: string): Promise<{ code: string }> {
      const code = String(Math.floor(100000 + Math.random() * 900000));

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
        throw new Error(`EMAIL_SEND_FAILED: ${text}`);
      }

      return { code };
    },
  };
}
