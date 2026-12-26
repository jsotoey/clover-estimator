import { db } from "@/lib/db";
import { ensureMerchants, getSession, unauthorized } from "@/lib/session";

/**
 * Admin only: turn the phone assistant on or off for a store (the Calls card on Today shows while it is on),
 * and optionally set the store's monthly minutes. Body: { id, enabled, minutes? }.
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  await ensureMerchants();
  const b = (await req.json().catch(() => ({}))) as { id?: number; enabled?: boolean; minutes?: number };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0 || typeof b.enabled !== "boolean") return Response.json({ error: "Send the store id and enabled true or false." }, { status: 400 });
  const minutes = Number.isInteger(b.minutes) && (b.minutes as number) > 0 && (b.minutes as number) <= 100000 ? (b.minutes as number) : null;
  const { rows } = await db().query(
    `UPDATE merchants SET phone_assistant = $2, call_minutes_plan = COALESCE($3, call_minutes_plan) WHERE id = $1 RETURNING id, phone_assistant, call_minutes_plan`,
    [id, b.enabled, minutes]);
  if (!rows[0]) return Response.json({ error: "Store not found." }, { status: 404 });
  return Response.json({ ok: true, store: rows[0] });
}
