import { getSession, unauthorized, ownsEstimate } from "@/lib/session";
import { db } from "@/lib/db";
import { reviewMessage, sendReviewRequest } from "@/lib/reviews";

/** GET: has this customer been asked yet? POST: send the Google review request now (once per job). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return unauthorized();
  const { id } = await ctx.params;
  if (!(await ownsEstimate(s, id))) return Response.json({ error: "Not found" }, { status: 404 });
  const { rows } = await db().query(`SELECT sent_at, source FROM review_requests WHERE estimate_id = $1`, [id]);
  return Response.json({ sent: !!rows[0], at: rows[0]?.sent_at ?? null, source: rows[0]?.source ?? null });
}

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return unauthorized();
  const { id } = await ctx.params;
  if (!(await ownsEstimate(s, id))) return Response.json({ error: "Not found" }, { status: 404 });
  const r = await sendReviewRequest(s.merchant.id, id, "manual");
  return Response.json({ ok: r.ok, message: reviewMessage(r) }, { status: r.ok || r.reason === "already" ? 200 : 400 });
}
