import type { BookingRequest, BookingSettings } from "./booking";
import { zonedClock, zonedDate } from "./booking";

/**
 * Emails sent the moment a visit is booked on our page (not waiting on Clover):
 *  - the customer: confirmation with date, time, address, what to expect, a calendar file
 *  - the shop (if it set an email): "new booking" with everything the estimator needs
 * Plain words, no marketing. Pure functions: sending happens in the web app.
 */

export interface Email { to: string; subject: string; text: string; html: string; replyTo?: string; attachments?: { Name: string; Content: string; ContentType: string }[] }

/** UTF-8 base64 without Node's Buffer (this module is also bundled for the browser). */
const base64 = (s: string) => btoa(Array.from(new TextEncoder().encode(s), (c) => String.fromCharCode(c)).join(""));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const nl2br = (s: string) => esc(s).replace(/\n/g, "<br>");

export function longDate(startIso: string, timeZone: string): string {
  const d = zonedDate(Date.parse(startIso), timeZone);
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

export function fullAddress(b: Pick<BookingRequest, "street" | "unit" | "city" | "zip">): string {
  return `${b.street.trim()}${b.unit?.trim() ? `, ${b.unit.trim()}` : ""}, ${b.city.trim()} ${b.zip.trim()}`;
}

/** Calendar-entry text: what it is, how to change it, who to call. Shared by the .ics file and the Google/Outlook buttons. */
export function icsNote(o: { storeName: string; phone: string | null; manageUrl?: string; websiteUrl?: string | null; changeHours?: number }): string {
  const hrs = o.changeHours ?? 24;
  return [
    `${o.storeName} is coming to measure.`,
    o.manageUrl ? `Cancel or reschedule (up to ${hrs} hours before): ${o.manageUrl}` : "",
    o.phone ? `Within ${hrs} hours, or any question: call or text ${o.phone}.` : "",
    o.websiteUrl ? `${o.websiteUrl}` : "",
  ].filter(Boolean).join("\n");
}

/** The sign-off: the shop's own signature if it set one, else its name. */
export function signatureText(s: Pick<BookingSettings, "signature">, storeName: string): string {
  return s.signature?.trim() || storeName;
}
const signatureHtml = (s: Pick<BookingSettings, "signature">, storeName: string) =>
  `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#16201B">${nl2br(signatureText(s, storeName))}</p>`;

/** What the customer is told about changing the visit, in one place so every email says the same thing. */
export function changePolicy(s: Pick<BookingSettings, "phone" | "changeHours">, manageUrl?: string): { text: string; html: string } {
  const hrs = s.changeHours;
  const call = s.phone ? `call or text ${s.phone}` : "reply to this email";
  if (!manageUrl) return { text: `Need to change it? ${call[0].toUpperCase()}${call.slice(1)}.`, html: `Need to change it? ${s.phone ? `Call or text <a href="tel:${s.phone.replace(/\D/g, "")}" style="color:#1F6B45;font-weight:600">${esc(s.phone)}</a>` : "Just reply to this email"}.` };
  const text = `Need to change it? You can cancel or reschedule yourself up to ${hrs} hours before the visit: ${manageUrl}\nWithin ${hrs} hours, please ${call}.`;
  const html = `Need to change it? You can <a href="${esc(manageUrl)}" style="color:#1F6B45;font-weight:600">cancel or reschedule online</a> up to ${hrs} hours before the visit. Within ${hrs} hours, please ${s.phone ? `call or text <a href="tel:${s.phone.replace(/\D/g, "")}" style="color:#1F6B45;font-weight:600">${esc(s.phone)}</a>` : "reply to this email"}.`;
  return { text, html };
}

/** A calendar file (.ics) so the customer can add the visit with one tap. */
export function visitIcs(o: { id: string; startIso: string; minutes: number; storeName: string; address: string; phone: string | null; manageUrl?: string; websiteUrl?: string | null; now?: number; sequence?: number; cancel?: boolean }): string {
  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const start = Date.parse(o.startIso);
  const fold = (line: string) => line.match(/.{1,73}/g)!.join("\r\n "); // RFC 5545 line folding
  const text = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fixro//Booking//EN", `METHOD:${o.cancel ? "CANCEL" : "PUBLISH"}`, "BEGIN:VEVENT",
    `UID:${o.id}@fixro`, `SEQUENCE:${o.sequence ?? 0}`, ...(o.cancel ? ["STATUS:CANCELLED"] : []), `DTSTAMP:${stamp(o.now ?? Date.now())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + o.minutes * 60_000)}`,
    fold(`SUMMARY:${text(`${o.storeName} visit (free measure)`)}`),
    fold(`LOCATION:${text(o.address)}`),
    fold(`DESCRIPTION:${text(icsNote(o))}`),
    ...(o.manageUrl ? [fold(`URL:${o.manageUrl}`)] : o.websiteUrl ? [fold(`URL:${o.websiteUrl}`)] : []),
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

function layout(title: string, body: string, footer: string): string {
  return `<!doctype html><html><body style="margin:0;background:#F6F5F1;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#16201B">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border:1px solid #E4E1D8;border-radius:18px;padding:24px">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.25">${esc(title)}</h1>${body}</div>
<p style="color:#5C665F;font-size:12px;text-align:center;margin:16px 0 0">${footer}</p></div></body></html>`;
}

const row = (k: string, v: string) =>
  `<tr><td style="padding:6px 12px 6px 0;color:#5C665F;font-size:14px;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;font-size:15px;font-weight:600">${v}</td></tr>`;

/** variant "moved": the shop changed the time after booking, so the same email says so and the calendar file updates the old entry. */
export function customerConfirmation(o: { id: string; storeName: string; s: BookingSettings; b: BookingRequest; manageUrl?: string; now?: number; variant?: "booked" | "moved"; sequence?: number }): Email {
  const { s, b } = o;
  const moved = o.variant === "moved";
  const day = longDate(b.start, s.timeZone);
  const time = zonedClock(Date.parse(b.start), s.timeZone);
  const addr = fullAddress(b);
  const policy = changePolicy(s, o.manageUrl);
  const links = calendarLinks({ startIso: b.start, minutes: s.minutes, title: `${o.storeName}: free measure`, address: addr,
    details: `${icsNote({ storeName: o.storeName, phone: s.phone, manageUrl: o.manageUrl, websiteUrl: s.websiteUrl, changeHours: s.changeHours })}\nProject: ${b.projectType}` });
  const calBtn = (href: string, label: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 6px 8px 0;padding:10px 14px;border:1px solid #CFCBC0;border-radius:10px;color:#16201B;text-decoration:none;font-size:14px;font-weight:600">${label}</a>`;
  const text = [
    `Hi ${b.firstName.trim()},`, "",
    moved ? `Your free measure with ${o.storeName} has a new time.` : `You're booked for a free measure with ${o.storeName}.`, "",
    `${moved ? "New time" : "When"}: ${day} at ${time} (about ${s.minutes} minutes)`,
    `Where: ${addr}`,
    `Project: ${b.projectType}`, "",
    `We'll measure, go over options with you, and send you a written estimate after the visit. No cost and no deposit.`, "",
    ...(o.manageUrl && !moved ? [`Want to help us prepare? Add photos or details about the job here: ${o.manageUrl}`, ""] : []),
    policy.text, "",
    `Add it to your calendar:`, `Google: ${links.google}`, `Outlook: ${links.outlook}`, `Apple: open the visit.ics file attached`, "",
    signatureText(s, o.storeName), ...(s.websiteUrl ? [s.websiteUrl] : []),
  ].join("\n");
  const html = layout(moved ? `Your visit moved, ${b.firstName.trim()}` : `You're booked, ${b.firstName.trim()}`,
    `<p style="margin:0 0 16px;font-size:15px">${moved ? "New time for your free measure with" : "Free measure with"} <b>${esc(o.storeName)}</b>.</p>
<table style="border-collapse:collapse;margin:0 0 16px">${row(moved ? "New time" : "When", `${esc(day)} at ${esc(time)}`)}${row("Where", esc(addr))}${row("Project", esc(b.projectType))}</table>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">We'll measure, go over options with you, and send you a written estimate after the visit. No cost and no deposit.</p>
${o.manageUrl && !moved ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Want to help us prepare? <a href="${esc(o.manageUrl)}" style="color:#1F6B45;font-weight:600">Add photos or details about the job</a>. It can help us fix it on the spot.</p>` : ""}
<p style="margin:0 0 8px;font-size:14px;font-weight:700">Add it to your calendar</p>
<div style="margin:0 0 16px">${calBtn(links.google, "Google Calendar")}${calBtn(links.outlook, "Outlook")}<span style="display:inline-block;font-size:13px;color:#5C665F">Apple: open the attached visit.ics</span></div>
<p style="margin:0;font-size:15px;line-height:1.5">${policy.html}</p>${signatureHtml(s, o.storeName)}`,
    `${esc(o.storeName)}${s.websiteUrl ? ` · <a href="${esc(s.websiteUrl)}" style="color:#5C665F">${esc(s.websiteUrl.replace(/^https:\/\//, ""))}</a>` : ""} · The calendar file attached adds this visit to your phone.`);
  return {
    to: b.email.trim(), replyTo: s.notifyEmail ?? undefined,
    subject: moved ? `Your visit moved: ${day.replace(/^\w+, /, "")} at ${time} with ${o.storeName}` : `You're booked: ${day.replace(/^\w+, /, "")} at ${time} with ${o.storeName}`,
    text, html,
    attachments: [{
      Name: "visit.ics", ContentType: "text/calendar; charset=utf-8; method=PUBLISH",
      Content: base64(visitIcs({ id: o.id, startIso: b.start, minutes: s.minutes, storeName: o.storeName, address: addr, phone: s.phone, manageUrl: o.manageUrl, websiteUrl: s.websiteUrl, now: o.now, sequence: o.sequence })),
    }],
  };
}

export function shopNotice(o: { storeName: string; s: BookingSettings; b: BookingRequest; photos: number; appUrl: string }): Email | null {
  const { s, b } = o;
  if (!s.notifyEmail) return null;
  const day = longDate(b.start, s.timeZone);
  const time = zonedClock(Date.parse(b.start), s.timeZone);
  const addr = fullAddress(b);
  const who = `${b.firstName.trim()} ${b.lastName.trim()}`;
  const text = [
    `New visit booked online`, "",
    `${day} at ${time} (${s.minutes} min)`, `${who}  ${b.phone}  ${b.email}`, `${addr}`, "",
    `${b.projectType}`, b.details.trim(), "",
    o.photos ? `${o.photos} photo${o.photos > 1 ? "s" : ""} in the app: ${o.appUrl}` : `Details in the app: ${o.appUrl}`,
  ].join("\n");
  const html = layout(`New visit: ${day.replace(/^\w+, /, "")} at ${time}`,
    `<table style="border-collapse:collapse;margin:0 0 16px">${row("Customer", esc(who))}${row("Phone", `<a href="tel:${b.phone.replace(/\D/g, "")}" style="color:#1F6B45">${esc(b.phone)}</a>`)}${row("Email", esc(b.email))}${row("Address", `<a href="https://maps.google.com/?q=${encodeURIComponent(addr)}" style="color:#1F6B45">${esc(addr)}</a>`)}${row("Project", esc(b.projectType))}</table>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5;background:#F6F5F1;border-radius:12px;padding:12px">${nl2br(b.details.trim())}</p>
<p style="margin:0"><a href="${esc(o.appUrl)}" style="display:inline-block;background:#1F6B45;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">Open in the app${o.photos ? ` (${o.photos} photo${o.photos > 1 ? "s" : ""})` : ""}</a></p>`,
    `Booked on your online booking page. It's on your booking calendar automatically.`);
  return { to: s.notifyEmail, replyTo: b.email.trim(), subject: `New visit: ${who}, ${day.replace(/^\w+, /, "")} at ${time}`, text, html };
}

/** The shop took the visit off the calendar: tell the customer, and let their calendar drop it (METHOD:CANCEL). */
export function customerCancelled(o: { id: string; storeName: string; s: BookingSettings; firstName: string; email: string; startIso: string; address: string; bookUrl?: string; now?: number; sequence?: number }): Email {
  const { s } = o;
  const day = longDate(o.startIso, s.timeZone);
  const time = zonedClock(Date.parse(o.startIso), s.timeZone);
  const again = o.bookUrl ? `To pick a new time: ${o.bookUrl}` : "";
  const reach = s.phone ? `Questions? Call or text ${s.phone}.` : "Questions? Just reply to this email.";
  const text = [`Hi ${o.firstName.trim()},`, "", `Your free measure with ${o.storeName} on ${day} at ${time} has been cancelled.`, "", again, reach, "", signatureText(s, o.storeName)].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  const html = layout(`Visit cancelled, ${o.firstName.trim()}`,
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Your free measure with <b>${esc(o.storeName)}</b> on <b>${esc(day)} at ${esc(time)}</b> has been cancelled.</p>
${o.bookUrl ? `<p style="margin:0 0 16px"><a href="${esc(o.bookUrl)}" style="display:inline-block;background:#1F6B45;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">Pick a new time</a></p>` : ""}
<p style="margin:0;font-size:15px">${s.phone ? `Questions? Call or text <a href="tel:${s.phone.replace(/\D/g, "")}" style="color:#1F6B45;font-weight:600">${esc(s.phone)}</a>.` : "Questions? Just reply to this email."}</p>${signatureHtml(s, o.storeName)}`,
    esc(o.storeName));
  return {
    to: o.email.trim(), replyTo: s.notifyEmail ?? undefined, subject: `Visit cancelled: ${day.replace(/^\w+, /, "")} at ${time} with ${o.storeName}`, text, html,
    attachments: [{ Name: "visit.ics", ContentType: "text/calendar; charset=utf-8; method=CANCEL",
      Content: base64(visitIcs({ id: o.id, startIso: o.startIso, minutes: s.minutes, storeName: o.storeName, address: o.address, phone: s.phone, now: o.now, sequence: o.sequence, cancel: true })) }],
  };
}

/** One-tap "add to calendar" links for the confirmation screen and email (Apple uses the .ics file). */
export function calendarLinks(o: { startIso: string; minutes: number; title: string; address: string; details: string }) {
  const start = Date.parse(o.startIso);
  const end = start + o.minutes * 60_000;
  const compact = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}/, "");
  const q = (p: Record<string, string>) => new URLSearchParams(p).toString();
  return {
    google: `https://calendar.google.com/calendar/render?${q({ action: "TEMPLATE", text: o.title, dates: `${compact(start)}/${compact(end)}`, details: o.details, location: o.address })}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${q({ path: "/calendar/action/compose", rru: "addevent", subject: o.title, startdt: iso(start), enddt: iso(end), location: o.address, body: o.details })}`,
    office365: `https://outlook.office.com/calendar/0/deeplink/compose?${q({ path: "/calendar/action/compose", rru: "addevent", subject: o.title, startdt: iso(start), enddt: iso(end), location: o.address, body: o.details })}`,
  };
}


/** The customer cancelled or moved the visit themselves from the link in their email: tell the shop. */
export function shopChangeNotice(o: { storeName: string; s: BookingSettings; who: string; phone: string; kind: "cancelled" | "moved"; oldStart: string; newStart?: string; appUrl: string }): Email | null {
  const { s } = o;
  if (!s.notifyEmail) return null;
  const fmt = (iso: string) => `${longDate(iso, s.timeZone)} at ${zonedClock(Date.parse(iso), s.timeZone)}`;
  const head = o.kind === "cancelled" ? `${o.who} cancelled their visit` : `${o.who} moved their visit`;
  const lines = o.kind === "cancelled" ? [`Was: ${fmt(o.oldStart)}`] : [`Was: ${fmt(o.oldStart)}`, `Now: ${fmt(o.newStart!)}`];
  const text = [head, "", ...lines, `Phone: ${o.phone}`, "", "Changed by the customer from the link in their email. Your calendar is already updated.", o.appUrl].join("\n");
  const html = layout(head, `<table style="border-collapse:collapse;margin:0 0 16px">${row("Was", esc(fmt(o.oldStart)))}${o.newStart ? row("Now", esc(fmt(o.newStart))) : ""}${row("Phone", esc(o.phone))}</table>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">The customer did this from the link in their email. Your calendar is already updated.</p>
<p style="margin:0"><a href="${esc(o.appUrl)}" style="display:inline-block;background:#1F6B45;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">Open the app</a></p>`, "Sent by your online booking.");
  return { to: s.notifyEmail, subject: `${head}: ${fmt(o.newStart ?? o.oldStart)}`, text, html };
}


/** A visit has ended and nobody has said how it went: ask the shop, with a button straight to the estimate. */
export function visitFollowUpNotice(o: { storeName: string; s: BookingSettings; who: string; phone: string; address: string; projectType: string; startIso: string; startUrl: string }): Email | null {
  const { s } = o;
  if (!s.notifyEmail) return null;
  const when = `${longDate(o.startIso, s.timeZone)} at ${zonedClock(Date.parse(o.startIso), s.timeZone)}`;
  const head = `How did the visit with ${o.who} go?`;
  const text = [head, "", `When: ${when}`, `Where: ${o.address}`, `Job: ${o.projectType}`, `Phone: ${o.phone}`, "", "Ready to estimate? Start it here (their details are filled in):", o.startUrl].join("\n");
  const html = layout(head, `<table style="border-collapse:collapse;margin:0 0 16px">${row("When", esc(when))}${row("Where", esc(o.address))}${row("Job", esc(o.projectType))}${row("Phone", esc(o.phone))}</table>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Ready to estimate? Their details are already filled in.</p>
<p style="margin:0"><a href="${esc(o.startUrl)}" style="display:inline-block;background:#1F6B45;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">Start the estimate</a></p>`, "Sent by your online booking.");
  return { to: s.notifyEmail, subject: head, text, html };
}


/** The shop has used most (or all) of its call minutes this month. Sent once per month per level. */
export function callUsageNotice(o: { storeName: string; s: BookingSettings; used: number; plan: number; level: "warn" | "over"; appUrl: string }): Email | null {
  if (!o.s.notifyEmail) return null;
  const pct = Math.round((o.used / Math.max(1, o.plan)) * 100);
  const head = o.level === "over" ? `Your phone assistant is out of minutes this month` : `Your phone assistant has used ${pct}% of this month's minutes`;
  const line = `${o.used} of ${o.plan} minutes used this month.`;
  const text = [head, "", line, o.level === "over" ? "Calls past the plan may be billed extra or stop being answered. Reply to this email and we'll sort it out." : "You can see every call, and what was booked, in the app.", o.appUrl].join("\n");
  const html = layout(head, `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(line)}</p>
<p style="margin:0"><a href="${esc(o.appUrl)}" style="display:inline-block;background:#1F6B45;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">See your calls</a></p>`, "Sent by your phone assistant.");
  return { to: o.s.notifyEmail, subject: head, text, html };
}


/** To the caller, right after they leave a message on the phone: we got it, and someone will call back. */
export function callReceivedNotice(o: { storeName: string; s: BookingSettings; name: string; email: string; question: string; urgent: boolean }): Email {
  const { s } = o;
  const first = o.name.trim().split(/\s+/)[0] || "there";
  const head = "We got your message";
  const when = o.urgent ? "Your message is marked urgent, so we'll call you as soon as we can." : "Someone will call you back, usually the next business day.";
  const call = s.phone ? `If it can't wait, call us at ${s.phone}.` : "";
  const text = [`Hi ${first},`, "", `Thanks for calling ${o.storeName}. We got your message and it's with our team.`, when, "", "What we have:", o.question, "", call, "", signatureText(s, o.storeName)].filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n");
  const html = layout(head, `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">Hi ${esc(first)},</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">Thanks for calling ${esc(o.storeName)}. We got your message and it's with our team. ${esc(when)}</p>
<p style="margin:0 0 4px;font-size:13px;color:#5b665f">What we have</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${nl2br(o.question)}</p>
${call ? `<p style="margin:0 0 4px;font-size:15px;line-height:1.5">${esc(call)}</p>` : ""}${signatureHtml(s, o.storeName)}`, "");
  return { to: o.email, subject: head, text, html };
}

/** Ask a customer for a Google review after a finished job. No review link: nothing is sent. */
/** A short "your shower door" style phrase from the job's only line item, or "" when it would read badly. */
export function jobPhrase(items: { description?: string }[] | null | undefined): string {
  if (!items || items.length !== 1) return "";
  const head = (items[0]?.description ?? "").split(/[,;(]/)[0]?.trim() ?? "";
  if (head.length < 3 || head.length > 40 || /\d/.test(head)) return "";
  return head.charAt(0).toLowerCase() + head.slice(1);
}

export function reviewRequestEmail(o: { storeName: string; s: BookingSettings; to: string; firstName: string; job?: string }): Email | null {
  const { s } = o;
  if (!s.reviewUrl || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.to)) return null;
  const name = o.firstName.trim();
  const hi = name ? `Hi ${name},` : "Hi,";
  const head = name ? `How did we do, ${name}?` : "How did we do?";
  const job = (o.job ?? "").trim();
  const line = `Thanks for choosing ${o.storeName}${job ? ` for your ${job}` : ""}. If you're happy with the work, a quick Google review helps a small shop a lot. It takes about a minute.`;
  const text = [hi, "", line, "", o.s.reviewUrl, "", o.s.signature ?? o.storeName].join("\n");
  const html = layout(head, `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${esc(hi)}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(line)}</p>
<p style="margin:0 0 16px"><a href="${esc(s.reviewUrl)}" style="display:inline-block;background:#1F6B45;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">Leave a Google review</a></p>
<p style="margin:0;font-size:15px;line-height:1.5">${nl2br(o.s.signature ?? o.storeName)}</p>`, o.storeName);
  return { to: o.to, subject: `How did we do? ${o.storeName}`, text, html, replyTo: s.notifyEmail ?? undefined };
}
