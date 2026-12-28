import { cleanVisitFields, bookingSettings, fitsHours, openSlots, visitLength, zonedInstant } from "@ce/core";
import { cancelVisit, editVisit, loadVisit, moveVisit } from "@/lib/visitChange";
import { publicOrigin } from "@/lib/origin";
import { db } from "@/lib/db";
import { busyTimes } from "@/lib/booking";
import { getSession, unauthorized } from "@/lib/session";

const ID = /^[0-9a-f-]{36}$/i;

async function storeSettings(merchantId: number) {
  const { rows } = await db().query<{ booking: unknown }>(`SELECT booking FROM merchants WHERE id = $1`, [merchantId]);
  return bookingSettings(rows[0]?.booking);
}

/** Open times to move this visit to (the shop's booking rules, but bookable from 1 hour out). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return unauthorized();
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const settings = { ...(await storeSettings(s.merchant.id)), noticeHours: 1 };
  const days = openSlots(settings, Date.now(), await busyTimes(s.merchant.id, db(), id));
  return Response.json({ days, timeZone: settings.timeZone }, { headers: { "cache-control": "no-store" } });
}

/**
 * retry       putting it on the Clover calendar failed: try again
 * cancel      free the time; Google-calendar stores also delete the calendar entry and email the customer (Clover stores: remove it there too)
 * reschedule  move it to { start } (ISO) or { date: "YYYY-MM-DD", time: "HH:MM" } in the store's time zone.
 *             The shop can pick any time; it only has to not overlap another visit. A visit already on the
 *             Clover calendar has to be moved there too (the customer gets Clover's update from that).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return unauthorized();
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { action?: string; start?: string; date?: string; time?: string; outcome?: string; force?: boolean; notify?: boolean; fields?: unknown };
  const { action } = body;

  if (action === "outcome") {
    const outcome = body.outcome === "done" || body.outcome === "no_show" ? body.outcome : null;
    const r = await db().query(`UPDATE bookings SET outcome = $3, updated_at = now() WHERE id = $1 AND merchant_id = $2`, [id, s.merchant.id, outcome]).catch(() => null);
    if (!r) return Response.json({ error: "Give it a minute and try again (the app is updating)." }, { status: 503 });
    return Response.json({ ok: true });
  }

  if (action === "reschedule") {
    const settings = await storeSettings(s.merchant.id);
    let start = body.start ? Date.parse(body.start) : NaN;
    if (Number.isNaN(start) && body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date) && body.time && /^\d{2}:\d{2}$/.test(body.time))
      start = zonedInstant(body.date, body.time, settings.timeZone);
    if (Number.isNaN(start)) return Response.json({ error: "Pick a new day and time." }, { status: 400 });
    if (start < Date.now()) return Response.json({ error: "That time has already passed." }, { status: 400 });
    const force = body.force === true;
    if (!force && !fitsHours(settings, start))
      return Response.json({ error: `A ${visitLength(settings)}-minute visit then would run past the visit hours, and Clover won't save it. Pick an earlier time.` }, { status: 400 });

    const v = await loadVisit(id, s.merchant.id);
    if (!v) return Response.json({ error: "Not found" }, { status: 404 });
    // The shop can pick any time; it only has to not overlap another visit. Google stores move the calendar entry and email the customer.
    const r = await moveVisit(v, start, { by: "shop", origin: publicOrigin(req), force, notify: body.notify !== false });
    if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
    return Response.json({ ok: true, onClover: v.status === "booked" && !settings.googleCalendarId, label: r.label, emailed: r.emailed, calendarNote: r.calendarNote ?? null });
  }

  if (action === "edit") {
    const c = cleanVisitFields(body.fields);
    if (!c.ok) return Response.json({ error: c.error }, { status: 400 });
    const v = await loadVisit(id, s.merchant.id);
    if (!v) return Response.json({ error: "Not found" }, { status: 404 });
    const r = await editVisit(v, c.f, { notify: body.notify === true });
    return r.ok ? Response.json({ ok: true, emailed: r.emailed, calendarNote: r.calendarNote ?? null }) : Response.json({ error: r.error }, { status: r.status });
  }

  if (action === "cancel") {
    const v = await loadVisit(id, s.merchant.id);
    if (!v) return Response.json({ error: "Not found" }, { status: 404 });
    const r = await cancelVisit(v, { by: "shop", origin: publicOrigin(req) });
    return r.ok ? Response.json({ ok: true, status: "cancelled", emailed: r.emailed, calendarNote: r.calendarNote ?? null }) : Response.json({ error: r.error }, { status: r.status });
  }

  const sql =
    action === "retry" ? `UPDATE bookings SET status = 'to_book', error = NULL, updated_at = now() WHERE id = $1 AND merchant_id = $2 AND status IN ('failed','test_run') RETURNING status`
    : null;
  if (!sql) return Response.json({ error: "Unknown action" }, { status: 400 });
  const r = await db().query(sql, [id, s.merchant.id]);
  return r.rowCount ? Response.json({ ok: true, status: r.rows[0].status }) : Response.json({ error: "That visit can't be changed right now." }, { status: 400 });
}
