import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";
import { createVisitCalendar, shareCalendar, googleConfigured, type CalShare } from "@/lib/gcal";

/**
 * Admin only: give a store its booking calendar. The calendar is owned by our Google service account, so the
 * store's own Workspace sharing rules don't matter. Safe to run again: it reuses the calendar it already made and
 * only adds the shares. Body: { id, name?, timeZone?, shares: [{ email, role: "reader" | "writer" }] }
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  if (!googleConfigured()) return Response.json({ error: "Google Calendar isn't set up yet (GOOGLE_SERVICE_ACCOUNT_JSON in Railway)." }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as { id?: number; name?: string; timeZone?: string; shares?: CalShare[] };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Pick a store." }, { status: 400 });
  const shares = (b.shares ?? []).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x?.email ?? "") && (x.role === "reader" || x.role === "writer"));
  const { rows } = await db().query<{ name: string; cal: string | null }>(`SELECT name, booking->>'googleCalendarId' AS cal FROM merchants WHERE id = $1`, [id]);
  if (!rows[0]) return Response.json({ error: "Store not found." }, { status: 404 });
  try {
    let cal = rows[0].cal;
    const created = !cal;
    if (!cal) {
      cal = await createVisitCalendar(b.name?.trim() || `${rows[0].name} Measure Visits`, b.timeZone?.trim() || "America/New_York");
      await db().query(
        `UPDATE merchants SET booking = COALESCE(booking, '{}'::jsonb) || jsonb_build_object('googleCalendarId', $2::text) WHERE id = $1`, [id, cal]);
    }
    for (const sh of shares) await shareCalendar(cal, sh);
    return Response.json({ ok: true, created, calendarId: cal, shared: shares.map((x) => x.email) });
  } catch (e) {
    console.error("booking calendar setup failed", e);
    return Response.json({ error: e instanceof Error ? e.message : "Could not set up the calendar." }, { status: 502 });
  }
}
