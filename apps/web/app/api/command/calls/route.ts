import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";
import { TAG_INFO } from "@ce/core";

/** Owner-only (admin PIN): every store's phone calls with their review, a summary and tag counts. Clients never see this. */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return unauthorized();
  if (s.role !== "admin") return Response.json({ error: "Owner only" }, { status: 403 });
  const u = new URL(req.url);
  const store = Number(u.searchParams.get("store")) || null;
  const days = Math.min(365, Math.max(1, Number(u.searchParams.get("days")) || 30));
  const { rows } = await db().query(
    `SELECT c.call_id, c.merchant_id, m.name AS store, c.started_at, c.seconds, c.from_number, c.caller_name, c.outcome, c.urgent, c.summary, c.transcript,
            r.tags, r.cost_cents, r.went_well, r.went_wrong, r.fix, r.ai, r.fix_applied, r.fix_note, (r.call_id IS NOT NULL) AS reviewed
       FROM calls c JOIN merchants m ON m.id = c.merchant_id LEFT JOIN call_reviews r ON r.call_id = c.call_id
      WHERE c.started_at > now() - ($1 || ' days')::interval AND ($2::int IS NULL OR c.merchant_id = $2)
      ORDER BY c.started_at DESC LIMIT 200`, [String(days), store]);
  const stores = (await db().query<{ id: number; name: string }>(`SELECT id, name FROM merchants WHERE active ORDER BY id`)).rows;
  const tagCounts: Record<string, number> = {};
  let minutes = 0, cost = 0, problems = 0;
  for (const r of rows as { seconds: number; cost_cents: number | null; tags: string[] | null }[]) {
    minutes += Math.ceil((r.seconds || 0) / 60); cost += r.cost_cents ?? 0;
    if (r.tags?.length) problems++;
    for (const t of r.tags ?? []) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
  }
  return Response.json({
    stores, days, tagInfo: TAG_INFO,
    summary: { calls: rows.length, minutes, costCents: cost, withProblems: problems, tagCounts },
    calls: rows,
  }, { headers: { "cache-control": "no-store" } });
}
