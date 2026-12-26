import { bookingSettings, callReceivedNotice } from "@ce/core";
import { bookingStore } from "@/lib/booking";
import { agentAllowed, agentArgs, say } from "@/lib/agentAuth";
import { noteCall } from "@/lib/calls";
import { db } from "@/lib/db";
import { publicOrigin } from "@/lib/origin";
import { sendEmail, senderFor } from "@/lib/mail";
import { pushAlert } from "@ce/core";

/**
 * For the phone receptionist: the caller has a question (or wants a call back) and doesn't want a booking.
 * Args: name, phone (defaults to the caller's number), email?, question, urgent? (true: broken glass, can't wait).
 * The shop gets an email (and a phone alert if urgent), and the call shows up in the app's Calls screen.
 */
export const dynamic = "force-dynamic";
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!agentAllowed(req)) return say({ error: "not allowed" }, 401);
  const store = await bookingStore((await ctx.params).slug);
  if (!store) return say({ error: "This business doesn't take messages this way." }, 404);
  const { args, call } = await agentArgs(req);
  const name = s(args.name).slice(0, 80);
  const question = s(args.question).slice(0, 1500);
  const callerPhone = s(call.from_number).replace(/^\+1/, "");
  const phone = (s(args.phone) || callerPhone).slice(0, 30);
  const rawEmail = s(args.email).toLowerCase().replace(/\s+/g, "");
  const email = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(rawEmail) ? rawEmail.slice(0, 120) : "";
  const urgent = args.urgent === true || /^(true|yes)$/i.test(s(args.urgent));
  if (!question) return say({ saved: false, problem: "Ask what the question is, then try again." });
  if (!phone) return say({ saved: false, problem: "Ask for the best phone number to call back." });

  const callId = s(call.call_id) || null;
  await noteCall(store.id, callId, { fromNumber: callerPhone, callerName: name, outcome: urgent ? "urgent" : "message", urgent, question });
  if (!callId) // a plain test with no call: keep it anyway so nothing is lost
    await db().query(`INSERT INTO calls (merchant_id, call_id, from_number, caller_name, outcome, urgent, question) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [store.id, `test-${Date.now()}`, phone, name || null, urgent ? "urgent" : "message", urgent, question]).catch(() => {});

  if (callId && email) await db().query(`UPDATE calls SET caller_email = $2 WHERE call_id = $1`, [callId, email]).catch(() => {});
  const st = bookingSettings((await db().query(`SELECT booking FROM merchants WHERE id = $1`, [store.id])).rows[0]?.booking);
  const origin = publicOrigin(req);
  if (st.notifyEmail) {
    const head = `${urgent ? "URGENT: " : ""}Call from ${name || phone}`;
    await sendEmail({
      to: st.notifyEmail, subject: head,
      text: [head, "", `Phone: ${phone}`, email ? `Email: ${email}` : "", name ? `Name: ${name}` : "", `Question: ${question}`, "", origin ? `${origin}/calls` : ""].filter((x) => x !== "").join("\n"),
      html: `<p style="font:15px/1.5 -apple-system,Segoe UI,sans-serif"><b>${esc(head)}</b></p><p style="font:15px/1.5 -apple-system,Segoe UI,sans-serif">Phone: ${esc(phone)}<br>${email ? `Email: ${esc(email)}<br>` : ""}${name ? `Name: ${esc(name)}<br>` : ""}Question: ${esc(question)}</p>${origin ? `<p><a href="${esc(origin)}/calls">Open the Calls screen</a></p>` : ""}`,
    }, senderFor(store.name, st.mailFrom)).catch(() => {});
  }
  let acked = false;
  if (email) {
    acked = await sendEmail(callReceivedNotice({ storeName: store.name, s: st, name, email, question, urgent }), senderFor(store.name, st.mailFrom)).then((r) => r.sent).catch(() => false);
    if (acked && callId) await db().query(`UPDATE calls SET ack_sent_at = now() WHERE call_id = $1`, [callId]).catch(() => {});
  }
  if (urgent)
    await pushAlert(process.env.ALERT_NTFY_TOPIC, { title: `URGENT call: ${name || phone}`, message: `Call ${phone}. ${question}`.slice(0, 900), urgent: true }).catch(() => false);
  return say({
    saved: true, urgent,
    tell_caller: urgent
      ? `I've flagged this as urgent and passed it to the team right now. Someone will call you back as soon as they can.${acked ? " I also emailed you a confirmation." : ""}`
      : `I've passed that along. Someone will call you back, usually the next business day.${acked ? " I also emailed you a confirmation." : ""}`,
  });
}
