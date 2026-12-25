import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";

/** Mark a call handled ("called back") or not. Body: { handled: boolean } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return unauthorized();
  const { id } = await ctx.params;
  if (!/^\d{1,12}$/.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { handled?: unknown };
  const r = await db().query(`UPDATE calls SET handled = $3 WHERE id = $1 AND merchant_id = $2`, [id, s.merchant.id, b.handled === true]);
  return r.rowCount ? Response.json({ ok: true }) : Response.json({ error: "Not found" }, { status: 404 });
}
