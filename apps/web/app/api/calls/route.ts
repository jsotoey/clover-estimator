import { db } from "@/lib/db";
import { monthUsage, syncRetell } from "@/lib/calls";
import { ensureMerchants, getSession, unauthorized } from "@/lib/session";

/** The signed-in store's phone calls (newest first, last 60 days) and this month's minutes against the plan. */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return unauthorized();
  await ensureMerchants();
  const sync = (await db().query<{ phone_assistant: boolean; phone_agent_id: string | null }>(`SELECT phone_assistant, phone_agent_id FROM merchants WHERE id = $1`, [s.merchant.id])).rows[0];
  const synced = sync?.phone_assistant ? await syncRetell(s.merchant.id, new URL(req.url).searchParams.get("sync") === "1") : null;
  const { rows } = await db().query(
    `SELECT c.id, c.started_at, c.seconds, c.from_number, c.caller_name, c.outcome, c.urgent, c.question, c.summary, c.transcript, c.handled, c.booking_id, c.caller_email, c.ack_sent_at,
            b.starts_at AS booking_starts_at, b.project_type AS booking_project
       FROM calls c LEFT JOIN bookings b ON b.id = c.booking_id
      WHERE c.merchant_id = $1 AND c.started_at > now() - interval '60 days'
      ORDER BY c.started_at DESC LIMIT 200`, [s.merchant.id]);
  const en = await db().query<{ phone_assistant: boolean }>(`SELECT phone_assistant FROM merchants WHERE id = $1`, [s.merchant.id]);
  return Response.json({ calls: rows, enabled: !!en.rows[0]?.phone_assistant, usage: await monthUsage(s.merchant.id), sync: synced }, { headers: { "cache-control": "no-store" } });
}
