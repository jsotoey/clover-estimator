import { createHmac, timingSafeEqual } from "node:crypto";
import { bookingSettings, callMinutes, callUsageNotice, usageOf, type Usage } from "@ce/core";
import { db } from "@/lib/db";
import { publicOrigin } from "@/lib/origin";
import { sendEmail, senderFor } from "@/lib/mail";

/**
 * Retell signs each webhook: header "v={ms timestamp},d={hex}", where d = HMAC-SHA256(body + timestamp) with the Retell API key
 * (the one with the webhook badge). Reject anything older than 5 minutes.
 */
export function retellSignatureOk(rawBody: string, apiKey: string, header: string | null, now = Date.now()): boolean {
  if (!apiKey || !header) return false;
  const m = /^v=(\d+),d=([0-9a-f]+)$/i.exec(header.trim());
  if (!m) return false;
  if (Math.abs(now - Number(m[1])) > 5 * 60_000) return false;
  const want = Buffer.from(createHmac("sha256", apiKey).update(rawBody + m[1]).digest("hex"));
  const got = Buffer.from(m[2].toLowerCase());
  return want.length === got.length && timingSafeEqual(want, got);
}

/** What a call turned into while it was happening (booked, left a question, flagged urgent). Keyed by Retell's call id. */
export async function noteCall(merchantId: number, callId: string | null, p: {
  fromNumber?: string; callerName?: string; outcome?: "booked" | "urgent" | "message"; urgent?: boolean; question?: string; bookingId?: string;
}): Promise<void> {
  if (!callId) return; // plain tests have no call id
  await db().query(
    `INSERT INTO calls (merchant_id, call_id, from_number, caller_name, outcome, urgent, question, booking_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (call_id) DO UPDATE SET
       from_number = COALESCE(calls.from_number, EXCLUDED.from_number),
       caller_name = COALESCE(EXCLUDED.caller_name, calls.caller_name),
       -- booking beats message beats nothing; urgent sticks
       outcome = CASE WHEN calls.outcome = 'booked' THEN calls.outcome ELSE COALESCE(EXCLUDED.outcome, calls.outcome) END,
       urgent = calls.urgent OR EXCLUDED.urgent,
       question = COALESCE(EXCLUDED.question, calls.question),
       booking_id = COALESCE(EXCLUDED.booking_id, calls.booking_id)`,
    [merchantId, callId, p.fromNumber || null, p.callerName || null, p.outcome ?? null, !!p.urgent, p.question || null, p.bookingId || null]
  ).catch((e) => console.error("could not note call", e));
}

/** This month's minutes for a store (month by the store's own time zone). */
export async function monthUsage(merchantId: number): Promise<Usage> {
  const { rows } = await db().query<{ plan: number; tz: string | null; used: string }>(
    `SELECT m.call_minutes_plan AS plan, m.booking->>'timeZone' AS tz,
            coalesce((SELECT sum(ceil(c.seconds / 60.0)) FROM calls c WHERE c.merchant_id = m.id
               AND date_trunc('month', c.started_at AT TIME ZONE coalesce(m.booking->>'timeZone','America/New_York'))
                 = date_trunc('month', now() AT TIME ZONE coalesce(m.booking->>'timeZone','America/New_York'))), 0) AS used
       FROM merchants m WHERE m.id = $1`, [merchantId]);
  const r = rows[0];
  return usageOf(Number(r?.used ?? 0), r?.plan ?? 300);
}

/** After a call is stored: email the shop once per month when they pass 80%, and once more when they run out. */
export async function checkUsageAlert(merchantId: number, req?: Request): Promise<void> {
  const u = await monthUsage(merchantId);
  if (u.level === "ok") return;
  const month = new Date().toISOString().slice(0, 7);
  const key = `${month}:${u.level}`;
  const claim = await db().query(
    `UPDATE merchants SET call_alert_sent = $2 WHERE id = $1 AND call_alert_sent IS DISTINCT FROM $2
       AND NOT (coalesce(call_alert_sent,'') = $3 AND $4 = 'warn') RETURNING name, booking`,
    [merchantId, key, `${month}:over`, u.level]);
  const r = claim.rows[0];
  if (!r) return;
  const s = bookingSettings(r.booking);
  const origin = publicOrigin(req);
  const n = callUsageNotice({ storeName: r.name, s, used: u.used, plan: u.plan, level: u.level, appUrl: origin ? `${origin}/calls` : "" });
  if (n) await sendEmail(n, senderFor(r.name, s.mailFrom));
}

export { callMinutes };
