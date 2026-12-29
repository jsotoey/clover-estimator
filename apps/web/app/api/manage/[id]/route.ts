import { bookingSettings, changeWindow, openSlots, zonedClock, longDate, fullAddress } from "@ce/core";
import { db } from "@/lib/db";
import { busyTimes } from "@/lib/booking";
import { publicOrigin } from "@/lib/origin";
import { cancelVisit, loadVisit, moveVisit } from "@/lib/visitChange";

/**
 * The customer's own link (/manage/<booking id>): see the visit, and cancel or move it until `changeHours` before it starts.
 * The booking's random id is the key, the same as the calendar-file link. Inside the window the answer is "call or text".
 */
export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;

async function limited(id: string): Promise<boolean> {
  const { rows } = await db().query<{ n: string }>(
    `SELECT count(*) AS n FROM events WHERE type = 'manage_try' AND detail::jsonb->>'booking' = $1 AND created_at > now() - interval '1 hour'`, [id]).catch(() => ({ rows: [{ n: "0" }] }));
  if (Number(rows[0].n) >= 30) return true;
  await db().query(`INSERT INTO events (type, detail) VALUES ('manage_try', $1)`, [JSON.stringify({ booking: id })]).catch(() => {});
  return false;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const v = await loadVisit(id);
  if (!v) return Response.json({ error: "Not found" }, { status: 404 });
  const s = bookingSettings(v.booking);
  const start = new Date(v.starts_at).getTime();
  const w = changeWindow(start, Date.now(), s.changeHours);
  const self = w.selfServe && v.status !== "cancelled" && !!s.googleCalendarId; // Clover-calendar stores can't be changed by the customer yet
  const photos = (await db().query<{ id: string }>(`SELECT id FROM files WHERE booking_id = $1 AND kind = 'photo' ORDER BY created_at`, [id])).rows.map((r) => r.id);
  const days = self ? openSlots(s, Date.now(), await busyTimes(v.merchant_id, db(), id)) : [];
  return Response.json({
    store: v.name, phone: s.phone, changeHours: s.changeHours, timeZone: s.timeZone, accent: s.accent, website: s.websiteUrl,
    firstName: v.first_name, cancelled: v.status === "cancelled", past: start < Date.now(), minutes: v.minutes,
    day: longDate(new Date(start).toISOString(), s.timeZone), time: zonedClock(start, s.timeZone),
    address: fullAddress({ street: v.street, unit: v.unit ?? undefined, city: v.city, zip: v.zip }),
    photos, project: v.project_type, details: v.details, theme: s.theme, hours: s.shopHours, selfServe: self, bookUrl: `/book/${v.slug}`, days,
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const v = await loadVisit(id);
  if (!v) return Response.json({ error: "Not found" }, { status: 404 });
  if (await limited(id)) return Response.json({ error: "Too many tries. Please call or text us." }, { status: 429 });
  const s = bookingSettings(v.booking);
  const w = changeWindow(new Date(v.starts_at).getTime(), Date.now(), s.changeHours);
  if (!w.selfServe || !s.googleCalendarId)
    return Response.json({ error: s.phone ? `Changes online close ${s.changeHours} hours before the visit. Please call or text ${s.phone}.` : `Changes online close ${s.changeHours} hours before the visit. Please reply to your confirmation email.` }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { action?: string; start?: string };
  const origin = publicOrigin(req);
  if (body.action === "cancel") {
    const r = await cancelVisit(v, { by: "customer", origin });
    return r.ok ? Response.json({ ok: true, emailed: r.emailed }) : Response.json({ error: r.error }, { status: r.status });
  }
  if (body.action === "reschedule") {
    const start = Date.parse(body.start ?? "");
    if (Number.isNaN(start)) return Response.json({ error: "Pick a new day and time." }, { status: 400 });
    // Only a time the booking page itself would offer (open hours, 24-hour notice, not already taken).
    const open = openSlots(s, Date.now(), await busyTimes(v.merchant_id, db(), id)).some((d) => d.slots.some((x) => Date.parse(x.start) === start));
    if (!open) return Response.json({ error: "That time isn't available. Please pick another." }, { status: 409 });
    const r = await moveVisit(v, start, { by: "customer", origin });
    return r.ok ? Response.json({ ok: true, emailed: r.emailed, day: longDate(new Date(start).toISOString(), s.timeZone), time: r.label }) : Response.json({ error: r.error }, { status: r.status });
  }
  return Response.json({ error: "Unknown action" }, { status: 400 });
}
