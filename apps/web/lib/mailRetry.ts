import type { Email } from "@ce/core";
import { sendEmail } from "@/lib/mail";

/** Resend allows about 2 emails a second; when two go out back to back the second can be refused with a 429. Wait a moment and try again. */
export async function sendWithRetry(e: Email, from?: string | null, wait = 1200): Promise<{ sent: boolean; reason?: string }> {
  const r = await sendEmail(e, from).catch((err) => ({ sent: false, reason: String(err) }));
  if (r.sent || !/429|rate|too many/i.test(r.reason ?? "")) return r;
  await new Promise((res) => setTimeout(res, wait));
  return sendEmail(e, from).catch((err) => ({ sent: false, reason: String(err) }));
}
