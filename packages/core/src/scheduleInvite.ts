import type { Email } from "./bookingEmail";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "Tuesday, January 19" from YYYY-MM-DD. */
export function niceDate(ymd: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${ymd}T12:00:00Z`));
}

/**
 * Sent once the deposit is paid: "pick your install date". Short and plain. It names the earliest date,
 * never promises a faster one (the shop will reach out if materials come in sooner).
 */
export function scheduleInvite(o: { storeName: string; firstName: string; email: string; earliest: string; url: string; phone?: string | null; replyTo?: string | null }): Email {
  const first = o.firstName.trim() || "there";
  const day = niceDate(o.earliest);
  const reach = o.phone ? `Questions? Call or text ${o.phone}.` : "Questions? Just reply to this email.";
  const text = [
    `Hi ${first},`, "",
    `Thanks, your deposit is in. Now you can pick your install date: ${o.url}`, "",
    `The earliest date is ${day}, so your materials have time to arrive. If we can get them sooner, we'll let you know and work with you on the best time.`, "",
    reach, "", o.storeName,
  ].join("\n");
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111118">
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Hi ${esc(first)},</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Thanks, your deposit is in. Now you can pick your install date.</p>
<p style="margin:0 0 16px"><a href="${esc(o.url)}" style="display:inline-block;background:#111118;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">Pick your install date</a></p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">The earliest date is <b>${esc(day)}</b>, so your materials have time to arrive. If we can get them sooner, we'll let you know and work with you on the best time.</p>
<p style="margin:0;font-size:15px">${esc(reach)}</p><p style="margin:16px 0 0;font-size:15px"><b>${esc(o.storeName)}</b></p></div>`;
  return { to: o.email.trim(), replyTo: o.replyTo ?? undefined, subject: `Pick your install date with ${o.storeName}`, text, html };
}
