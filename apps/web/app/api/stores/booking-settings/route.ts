import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";
import { bookingSettings } from "@ce/core";

/**
 * Admin only: change a store's booking settings (on/off, hours, notify email, calendar shares, ...).
 * Body: { id, booking: { ...fields to change } }. The change is merged into what the store already has, then
 * run through the same parser the booking page uses, so bad values fall back to safe ones instead of being saved.
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { id?: number; booking?: Record<string, unknown> };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Pick a store." }, { status: 400 });
  if (!b.booking || typeof b.booking !== "object" || Array.isArray(b.booking)) return Response.json({ error: "Send the settings to change." }, { status: 400 });
  const { rows } = await db().query<{ booking: unknown }>(`SELECT booking FROM merchants WHERE id = $1`, [id]);
  if (!rows[0]) return Response.json({ error: "Store not found." }, { status: 404 });
  const current = rows[0].booking && typeof rows[0].booking === "object" ? (rows[0].booking as Record<string, unknown>) : {};
  const next = bookingSettings({ ...current, ...b.booking });
  await db().query(`UPDATE merchants SET booking = $2::jsonb WHERE id = $1`, [id, JSON.stringify(next)]);
  return Response.json({ ok: true, booking: next });
}
