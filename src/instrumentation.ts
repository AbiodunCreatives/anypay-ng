/**
 * Next.js instrumentation hook — runs once on server startup.
 * Wires the real email OTP sender if RESEND_API_KEY is set.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { setCodeSender } = await import("@/lib/merchants/service");
    const { makeEmailSender } = await import("@/lib/merchants/emailSender");
    setCodeSender(makeEmailSender());
  }
}
