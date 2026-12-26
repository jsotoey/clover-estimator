import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";

/** Owner-only: tick a call's suggested fix as applied, with a short note (for example "prompt V17"). */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return unauthorized();
  if (s.role !== "admin") return Response.json({ error: "Owner only" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { callId?: string; applied?: boolean; note?: string };
  if (typeof b.callId !== "string") return Response.json({ error: "Missing call" }, { status: 400 });
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 200) : null;
  await db().query(`UPDATE call_reviews SET fix_applied = $2, fix_note = $3 WHERE call_id = $1`, [b.callId, !!b.applied, note || null]);
  return Response.json({ ok: true });
}
