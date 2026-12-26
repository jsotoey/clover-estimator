import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";
import { reviewCall } from "@/lib/callReview";

/** Owner-only: (re)review one call, or the next batch of calls that have no review yet (the AI write-up costs a cent or two each). */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return unauthorized();
  if (s.role !== "admin") return Response.json({ error: "Owner only" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { callId?: string; ai?: boolean };
  const ai = body.ai !== false;
  if (typeof body.callId === "string") return Response.json({ ok: await reviewCall(body.callId, ai) });
  const { rows } = await db().query<{ call_id: string }>(
    `SELECT c.call_id FROM calls c LEFT JOIN call_reviews r ON r.call_id = c.call_id WHERE r.call_id IS NULL AND c.transcript IS NOT NULL ORDER BY c.started_at DESC LIMIT 15`);
  let done = 0;
  for (const r of rows) if (await reviewCall(r.call_id, ai).catch(() => false)) done++;
  return Response.json({ ok: true, reviewed: done, more: rows.length === 15 });
}
