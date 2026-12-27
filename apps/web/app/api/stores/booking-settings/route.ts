import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";
import { bookingSettings } from "@ce/core";

/** Admin only: the connection settings of one store (who gets emails, the sender, the calendar and who it is shared with). GET ?id= */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Pick a store." }, { status: 400 });
  const { rows } = await db().query<{ booking: unknown }>(`SELECT booking FROM merchants WHERE id = $1`, [id]);
  if (!rows[0]) return Response.json({ error: "Store not found." }, { status: 404 });
  const b = bookingSettings(rows[0].booking);
  return Response.json(
    { notifyEmail: b.notifyEmail, mailFrom: b.mailFrom, googleCalendarId: b.googleCalendarId, calendarShares: b.calendarShares, busyCalendars: b.busyCalendars },
    { headers: { "cache-control": "no-store" } });
}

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
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const bk = b.booking;
  if (typeof bk.notifyEmail === "string" && bk.notifyEmail.trim() && !email.test(bk.notifyEmail.trim())) return Response.json({ error: "That email address doesn't look right." }, { status: 400 });
  if (typeof bk.mailFrom === "string" && bk.mailFrom.trim() && bookingSettings({ mailFrom: bk.mailFrom }).mailFrom === null) return Response.json({ error: "The sender should look like: Name <address@yourdomain.com>" }, { status: 400 });
  const { rows } = await db().query<{ booking: unknown }>(`SELECT booking FROM merchants WHERE id = $1`, [id]);
  if (!rows[0]) return Response.json({ error: "Store not found." }, { status: 404 });
  const current = rows[0].booking && typeof rows[0].booking === "object" ? (rows[0].booking as Record<string, unknown>) : {};
  const next = bookingSettings({ ...current, ...b.booking });
  await db().query(`UPDATE merchants SET booking = $2::jsonb WHERE id = $1`, [id, JSON.stringify(next)]);
  return Response.json({ ok: true, booking: next });
}
