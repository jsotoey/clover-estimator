import type { Email } from "@ce/core";

/**
 * Sends email through Resend (or Postmark). Needs, in Railway → web → Variables:
 *   RESEND_API_KEY         a Resend API key (resend.com), or POSTMARK_SERVER_TOKEN for Postmark
 *   MAIL_FROM              a sender on a domain verified there, e.g. "Leal Glass & Mirror <bookings@getfixro.com>"
 *   SEND_ONLY_TO           (testing) comma list of emails/phones; anything else is skipped, like the worker
 * Missing token or sender: nothing is sent and the reason is returned (bookings still work).
 */
export async function sendEmail(e: Email, fromOverride?: string | null): Promise<{ sent: boolean; reason?: string }> {
  // Pasted keys sometimes carry quotes or spaces; Resend keys never contain either.
  const resend = process.env.RESEND_API_KEY?.trim().replace(/^["']|["']$/g, "") || undefined;
  const token = process.env.POSTMARK_SERVER_TOKEN;
  const from = fromOverride || process.env.MAIL_FROM?.trim().replace(/^["']|["']$/g, "") || undefined;
  if ((!resend && !token) || !from) return { sent: false, reason: "email not set up (RESEND_API_KEY / MAIL_FROM)" };
  const lock = (process.env.SEND_ONLY_TO ?? "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (lock.length && !lock.includes(e.to.trim().toLowerCase())) return { sent: false, reason: "test lock: recipient not on SEND_ONLY_TO" };
  if (resend) return sendResend(resend, from, e);
  try {
    const r = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "X-Postmark-Server-Token": token ?? "" },
      body: JSON.stringify({
        From: from, To: e.to, ReplyTo: e.replyTo, Subject: e.subject, TextBody: e.text, HtmlBody: e.html,
        Attachments: e.attachments, MessageStream: "outbound",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) return { sent: true };
    const j = (await r.json().catch(() => ({}))) as { Message?: string };
    return { sent: false, reason: `Postmark ${r.status}: ${j.Message ?? "error"}` };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** Resend's HTTP API (Railway blocks plain SMTP, so an HTTP sender is needed). */
async function sendResend(key: string, from: string, e: Email): Promise<{ sent: boolean; reason?: string }> {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from, to: [e.to], reply_to: e.replyTo, subject: e.subject, text: e.text, html: e.html,
        attachments: e.attachments?.map((a) => ({ filename: a.Name, content: a.Content, content_type: a.ContentType })),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) return { sent: true };
    const j = (await r.json().catch(() => ({}))) as { message?: string };
    return { sent: false, reason: `Resend ${r.status}: ${j.message ?? "error"}` };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * The "From" for a store's emails: the store's own name on the app's sending address. A store can set its own
 * full sender (mailFrom) once its domain is verified; otherwise MAIL_FROM supplies the address and the store the name.
 */
export function senderFor(storeName: string, mailFrom: string | null | undefined, envFrom: string | undefined = process.env.MAIL_FROM): string | null {
  if (mailFrom) return mailFrom;
  const raw = envFrom?.trim().replace(/^["']|["']$/g, "");
  if (!raw) return null;
  const addr = raw.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? (/^[^\s@<>]+@[^\s@<>]+$/.test(raw) ? raw : null);
  if (!addr) return raw;
  const name = storeName.replace(/["<>\r\n]/g, "").trim();
  return name ? `${name} <${addr}>` : addr;
}
