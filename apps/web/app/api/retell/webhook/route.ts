import { secondsFromCall, wasTransferred } from "@ce/core";
import { db } from "@/lib/db";
import { retellSignatureOk, checkUsageAlert } from "@/lib/calls";

/**
 * Retell calls this when a call ends (and again when its analysis is ready). Register it on the Retell agent as
 *   https://<app>/api/retell/webhook?store=<store slug>
 * It needs RETELL_API_KEY in Railway (the key with the webhook badge) to check the signature.
 * Stores the call length, summary and transcript, and counts the minutes toward the month.
 */
export const dynamic = "force-dynamic";
const t = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

export async function POST(req: Request) {
  const raw = await req.text();
  if (!retellSignatureOk(raw, process.env.RETELL_API_KEY ?? "", req.headers.get("x-retell-signature"))) return new Response("bad signature", { status: 401 });
  let body: { event?: string; call?: Record<string, unknown> };
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const call = body.call ?? {};
  const callId = typeof call.call_id === "string" ? call.call_id : null;
  if (!callId || (body.event !== "call_ended" && body.event !== "call_analyzed")) return new Response("ok");

  const slug = new URL(req.url).searchParams.get("store") ?? "";
  const known = await db().query<{ merchant_id: number }>(`SELECT merchant_id FROM calls WHERE call_id = $1`, [callId]);
  const m = known.rows[0]?.merchant_id ?? (await db().query<{ id: number }>(`SELECT id FROM merchants WHERE slug = $1 AND active`, [slug])).rows[0]?.id;
  if (!m) return new Response("unknown store", { status: 404 });

  const seconds = secondsFromCall(call);
  const analysis = (call.call_analysis ?? {}) as Record<string, unknown>;
  const from = t(call.from_number, 30)?.replace(/^\+1/, "") ?? null;
  const transferred = wasTransferred(call.disconnection_reason);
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
       -- something that happened on the call (booked, message, urgent) wins; otherwise transferred, else a plain call
       outcome = COALESCE(calls.outcome, EXCLUDED.outcome)`,
    [m, callId, from, startedAt, seconds, t(analysis.call_summary, 2000), t(call.transcript, 60000), transferred ? "transferred" : seconds < 8 ? "no_answer" : "info"]);
  await checkUsageAlert(m, req).catch((e) => console.error("usage alert failed", e));
  return new Response("ok");
}
