import { createHmac, timingSafeEqual } from "node:crypto";
import { bookingSettings, callMinutes, callUsageNotice, usageOf, secondsFromCall, wasTransferred, type Usage } from "@ce/core";
import { db } from "@/lib/db";
import { publicOrigin, staffOrigin } from "@/lib/origin";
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
  const origin = staffOrigin(req);
  const n = callUsageNotice({ storeName: r.name, s, used: u.used, plan: u.plan, level: u.level, appUrl: origin ? `${origin}/calls` : "" });
  if (n) await sendEmail(n, senderFor(r.name, s.mailFrom));
}

export { callMinutes };


const tx = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

/** Save (or fill in) one call as Retell describes it. Used by the webhook and by the sync below. */
export async function storeRetellCall(merchantId: number, call: Record<string, unknown>): Promise<void> {
  const callId = typeof call.call_id === "string" ? call.call_id : null;
  if (!callId) return;
  const seconds = secondsFromCall(call);
  const analysis = (call.call_analysis ?? {}) as Record<string, unknown>;
  const from = tx(call.from_number, 30)?.replace(/^\+1/, "") ?? null;
  const startedAt = typeof call.start_timestamp === "number" ? new Date(call.start_timestamp).toISOString() : null;
  await db().query(
    `INSERT INTO calls (merchant_id, call_id, from_number, started_at, seconds, summary, transcript, outcome)
     VALUES ($1,$2,$3,COALESCE($4::timestamptz, now()),$5,$6,$7,$8)
     ON CONFLICT (call_id) DO UPDATE SET
       from_number = COALESCE(calls.from_number, EXCLUDED.from_number),
       started_at = COALESCE($4::timestamptz, calls.started_at),
       seconds = GREATEST(calls.seconds, EXCLUDED.seconds),
       summary = COALESCE(EXCLUDED.summary, calls.summary),
       transcript = COALESCE(EXCLUDED.transcript, calls.transcript),
       outcome = COALESCE(calls.outcome, EXCLUDED.outcome)`,
    [merchantId, callId, from, startedAt, seconds, tx(analysis.call_summary, 2000), tx(call.transcript, 60000),
      wasTransferred(call.disconnection_reason) ? "transferred" : seconds < 8 ? "no_answer" : "info"]);
}

let lastSync = 0;
/**
 * Pull the store's recent calls straight from Retell (length, transcript, summary), so the Calls screen fills in
 * even if the end-of-call webhook never arrives. Needs RETELL_API_KEY and the store's phone_agent_id.
 */
export async function syncRetell(merchantId: number, force = false): Promise<{ ok: boolean; reason?: string; count?: number }> {
  const key = process.env.RETELL_API_KEY?.trim();
  if (!key) return { ok: false, reason: "no-key" };
  const agent = (await db().query<{ phone_agent_id: string | null }>(`SELECT phone_agent_id FROM merchants WHERE id = $1`, [merchantId])).rows[0]?.phone_agent_id;
  if (!agent) return { ok: false, reason: "no-agent" };
  if (!force && Date.now() - lastSync < 60_000) return { ok: true, count: 0 };
  lastSync = Date.now();
  try {
    const r = await fetch("https://api.retellai.com/v2/list-calls", {
      method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ filter_criteria: { agent_id: [agent] }, sort_order: "descending", limit: 100 }),
    });
    if (!r.ok) return { ok: false, reason: `retell-${r.status}` };
    const list = (await r.json()) as Record<string, unknown>[];
    for (const c of list) if (c.call_status === "ended" || c.call_status === "error" || typeof c.end_timestamp === "number") await storeRetellCall(merchantId, c);
    await checkUsageAlert(merchantId).catch(() => {});
    return { ok: true, count: list.length };
  } catch { return { ok: false, reason: "network" }; }
}
