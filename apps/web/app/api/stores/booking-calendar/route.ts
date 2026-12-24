import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";
import { bookingSettings, cleanShares } from "@ce/core";
import { ensureWatch, syncStore } from "@/lib/calSync";
import { publicOrigin } from "@/lib/origin";
import { createVisitCalendar, shareCalendar, googleConfigured, type CalShare } from "@/lib/gcal";

/**
 * Admin only: give a store its booking calendar. The calendar is owned by our Google service account, so the
 * store's own Workspace sharing rules don't matter. Safe to run again: it reuses the calendar it already made and
 * only adds the shares. Who gets the calendar comes from the store's own booking settings (calendarShares);
 * extra people can be passed as well. Body: { id, shares?: [{ email, role: "reader" | "writer" }] }
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  if (!googleConfigured()) return Response.json({ error: "Google Calendar isn't set up yet (GOOGLE_SERVICE_ACCOUNT_JSON in Railway)." }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as { id?: number; shares?: CalShare[] };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Pick a store." }, { status: 400 });
  const { rows } = await db().query<{ name: string; booking: unknown }>(`SELECT name, booking FROM merchants WHERE id = $1`, [id]);
  if (!rows[0]) return Response.json({ error: "Store not found." }, { status: 404 });
  const settings = bookingSettings(rows[0].booking);
  const shares = cleanShares([...settings.calendarShares, ...(b.shares ?? [])]);
  try {
    let cal = settings.googleCalendarId;
    const created = !cal;
    if (!cal) {
      cal = await createVisitCalendar(settings.calendarName ?? `${rows[0].name} Measure Visits`, settings.timeZone);
      await db().query(
        `UPDATE merchants SET booking = COALESCE(booking, '{}'::jsonb) || jsonb_build_object('googleCalendarId', $2::text) WHERE id = $1`, [id, cal]);
    }
    for (const sh of shares) await shareCalendar(cal, sh);
    // Start listening for the office's edits (and pick up any that already happened).
    const origin = publicOrigin(req);
    const watch = await ensureWatch(id, cal, origin).catch((e) => `failed: ${e instanceof Error ? e.message : e}`);
    const sync = await syncStore(id, origin).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    return Response.json({ ok: true, created, calendarId: cal, shared: shares.map((x) => x.email), watch, sync });
  } catch (e) {
    console.error("booking calendar setup failed", e);
    return Response.json({ error: e instanceof Error ? e.message : "Could not set up the calendar." }, { status: 502 });
  }
}
