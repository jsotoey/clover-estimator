import { bookingSettings, changedFields, customerCancelled, customerConfirmation, fitsHours, visitDetailsUpdated, visitNote, type VisitFields, fullAddress, shopChangeNotice, visitLength, zonedClock, type BookingSettings } from "@ce/core";
import { db } from "@/lib/db";
import { busyTimes } from "@/lib/booking";
import { deleteVisitEvent, googleConfigured, moveVisitEvent, updateVisitEventDetails } from "@/lib/gcal";
import { sendEmail, senderFor } from "@/lib/mail";

/**
 * Moving or cancelling a visit, one way for everyone: the shop in the app and the customer from their email link.
 * Updates the booking, the Google Calendar entry (for Google stores), and emails the customer (and the shop when the customer did it).
 */
export interface VisitRow {
  id: string; merchant_id: number; status: string; starts_at: Date; minutes: number; buffer_minutes: number; gcal_event_id: string | null;
  first_name: string; last_name: string; email: string; phone: string; street: string; unit: string | null; city: string; zip: string;
  project_type: string; details: string; slug: string; name: string; booking: unknown;
}
export type ChangeResult = { ok: true; label: string; emailed: boolean; calendarNote?: string } | { ok: false; status: number; error: string };
type By = "shop" | "customer";

export async function loadVisit(id: string, merchantId?: number): Promise<VisitRow | null> {
  const { rows } = await db().query<VisitRow>(
    `SELECT b.id, b.merchant_id, b.status, b.starts_at, b.minutes, b.buffer_minutes, to_jsonb(b) ->> 'gcal_event_id' AS gcal_event_id,
            b.first_name, b.last_name, b.email, b.phone, b.street, b.unit, b.city, b.zip, b.project_type, b.details, m.slug, m.name, m.booking
       FROM bookings b JOIN merchants m ON m.id = b.merchant_id WHERE b.id = $1 AND ($2::int IS NULL OR b.merchant_id = $2)`, [id, merchantId ?? null]);
  return rows[0] ?? null;
}

const addr = (v: VisitRow) => fullAddress({ street: v.street, unit: v.unit ?? undefined, city: v.city, zip: v.zip });
export const manageUrl = (origin: string | null, id: string) => (origin ? `${origin}/manage/${id}` : undefined);
const onGoogle = (v: VisitRow, s: BookingSettings) => !!s.googleCalendarId && googleConfigured() && !!v.gcal_event_id;

export async function moveVisit(v: VisitRow, startMs: number, o: { by: By; origin: string | null; minNoticeMs?: number; force?: boolean; notify?: boolean }): Promise<ChangeResult> {
  const s = bookingSettings(v.booking);
  // force (shop only): emergencies can go outside visit hours or overlap another visit's drive time. notify false: the shop is calling the customer instead of emailing.
  const force = o.by === "shop" && !!o.force;
  if (v.status === "cancelled" || v.status === "booking") return { ok: false, status: 400, error: "That visit can't be moved right now." };
  if (startMs < Date.now()) return { ok: false, status: 400, error: "That time has already passed." };
  if (!force && !fitsHours(s, startMs)) return { ok: false, status: 400, error: `A ${visitLength(s)}-minute visit then would run past the visit hours. Pick an earlier time.` };
  const oldIso = new Date(v.starts_at).toISOString();
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(91000000 + $1)`, [v.merchant_id]);
    const cur = await client.query<{ status: string }>(`SELECT status FROM bookings WHERE id = $1 FOR UPDATE`, [v.id]);
    if (!cur.rows[0] || cur.rows[0].status === "cancelled") { await client.query("ROLLBACK"); return { ok: false, status: 400, error: "That visit was already cancelled." }; }
    const end = startMs + (v.minutes + v.buffer_minutes) * 60_000;
    const clash = (await busyTimes(v.merchant_id, client, v.id)).some((b) => startMs < b.start + (b.minutes + b.bufferMinutes) * 60_000 && b.start < end);
    if (clash && !force) { await client.query("ROLLBACK"); return { ok: false, status: 409, error: "That time was just taken (it includes drive time). Pick another." }; }
    await client.query(`UPDATE bookings SET starts_at = $2, updated_at = now(), error = NULL WHERE id = $1`, [v.id, new Date(startMs).toISOString()]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23505") return { ok: false, status: 409, error: "Another visit starts at that exact time." };
    throw e;
  } finally { client.release(); }

  const newIso = new Date(startMs).toISOString();
  let calendarNote: string | undefined;
  if (onGoogle(v, s)) {
    try { await moveVisitEvent(s.googleCalendarId!, v.gcal_event_id!, { start: newIso, minutes: v.minutes, timeZone: s.timeZone }); }
    catch (e) {
      calendarNote = `Moved in the app, but the Google Calendar entry didn't move: ${e instanceof Error ? e.message : String(e)}. Move it there too.`;
      await db().query(`UPDATE bookings SET error = $2 WHERE id = $1`, [v.id, calendarNote]).catch(() => {});
    }
  } else if (v.status === "booked" && !s.googleCalendarId) {
    calendarNote = "Moved in the app. No Google calendar is connected for this store, so nothing was moved on a calendar. If you also keep it on the Clover calendar, move it there too.";
    await db().query(`UPDATE bookings SET error = $2 WHERE id = $1`, [v.id, calendarNote]).catch(() => {});
  }

  const from = senderFor(v.name, s.mailFrom);
  const mail = o.notify === false ? { sent: false, reason: "not emailed (the shop is calling the customer)" } : await sendEmail(customerConfirmation({
    id: v.id, storeName: v.name, s, variant: "moved", manageUrl: manageUrl(o.origin, v.id), sequence: Math.floor(Date.now() / 60_000),
    b: { firstName: v.first_name, lastName: v.last_name, email: v.email, phone: v.phone, street: v.street, unit: v.unit ?? undefined, city: v.city, zip: v.zip, projectType: v.project_type, details: v.details, start: newIso },
  }), from);
  if (o.by === "customer") {
    const n = shopChangeNotice({ storeName: v.name, s, who: `${v.first_name} ${v.last_name}`.trim(), phone: v.phone, kind: "moved", oldStart: oldIso, newStart: newIso, appUrl: `${o.origin ?? ""}/visits` });
    if (n) await sendEmail(n, from);
  }
  await db().query(`INSERT INTO events (type, detail) VALUES ('visit_moved', $1)`, [JSON.stringify({ booking: v.id, by: o.by, from: oldIso, to: newIso, email: mail, forced: force })]).catch(() => {});
  return { ok: true, label: zonedClock(startMs, s.timeZone), emailed: mail.sent, calendarNote };
}

export async function cancelVisit(v: VisitRow, o: { by: By; origin: string | null }): Promise<ChangeResult> {
  const s = bookingSettings(v.booking);
  if (v.status === "booking") return { ok: false, status: 400, error: "That visit can't be changed right now." };
  if (v.status === "cancelled") return { ok: true, label: "", emailed: false };
  await db().query(`UPDATE bookings SET status = 'cancelled', updated_at = now(), error = NULL WHERE id = $1`, [v.id]);
  let calendarNote: string | undefined;
  if (onGoogle(v, s)) {
    try { await deleteVisitEvent(s.googleCalendarId!, v.gcal_event_id!); }
    catch (e) { calendarNote = `Cancelled in the app, but the Google Calendar entry is still there: ${e instanceof Error ? e.message : String(e)}. Delete it there too.`; await db().query(`UPDATE bookings SET error = $2 WHERE id = $1`, [v.id, calendarNote]).catch(() => {}); }
  } else if (v.status === "booked" && !s.googleCalendarId) calendarNote = "Cancelled in the app. No Google calendar is connected for this store, so nothing was removed from a calendar. If it is on the Clover calendar, remove it there too.";
  const iso = new Date(v.starts_at).toISOString();
  const from = senderFor(v.name, s.mailFrom);
  const mail = await sendEmail(customerCancelled({
    id: v.id, storeName: v.name, s, firstName: v.first_name, email: v.email, startIso: iso, address: addr(v),
    bookUrl: o.origin ? `${o.origin}/book/${v.slug}` : undefined, sequence: Math.floor(Date.now() / 60_000),
  }), from);
  if (o.by === "customer") {
    const n = shopChangeNotice({ storeName: v.name, s, who: `${v.first_name} ${v.last_name}`.trim(), phone: v.phone, kind: "cancelled", oldStart: iso, appUrl: `${o.origin ?? ""}/visits` });
    if (n) await sendEmail(n, from);
  }
  await db().query(`INSERT INTO events (type, detail) VALUES ('visit_cancelled', $1)`, [JSON.stringify({ booking: v.id, by: o.by, email: mail })]).catch(() => {});
  return { ok: true, label: "", emailed: mail.sent, calendarNote };
}

/**
 * The shop fixes a visit's details (name, phone, email, address, project, notes). Updates the booking and the Google
 * Calendar entry; emails the customer what changed only when `notify` is on (the shop may be calling instead).
 * The app shows the old and new values in a popup and asks for a confirm before this runs.
 */
export async function editVisit(v: VisitRow, f: VisitFields, o: { notify: boolean }): Promise<ChangeResult & { changed?: number }> {
  if (v.status === "cancelled") return { ok: false, status: 400, error: "That visit was cancelled." };
  const before: VisitFields = { firstName: v.first_name, lastName: v.last_name, email: v.email, phone: v.phone, street: v.street, unit: v.unit ?? "", city: v.city, zip: v.zip, projectType: v.project_type, details: v.details };
  const changes = changedFields(before, f);
  if (!changes.length) return { ok: false, status: 400, error: "Nothing was changed." };
  await db().query(
    `UPDATE bookings SET first_name = $2, last_name = $3, email = $4, phone = $5, street = $6, unit = $7, city = $8, zip = $9, project_type = $10, details = $11, updated_at = now() WHERE id = $1`,
    [v.id, f.firstName, f.lastName, f.email, f.phone, f.street, f.unit || null, f.city, f.zip, f.projectType, f.details]);
  const s = bookingSettings(v.booking);
  let calendarNote: string | undefined;
  if (onGoogle(v, s)) {
    try {
      const b = { ...f, start: new Date(v.starts_at).toISOString() };
      await updateVisitEventDetails(s.googleCalendarId!, v.gcal_event_id!, {
        title: `Free measure: ${f.firstName} ${f.lastName}`.trim(),
        description: visitNote(b, 0) + `\nEmail: ${f.email}`,
        location: `${f.street}${f.unit ? ` ${f.unit}` : ""}, ${f.city} ${f.zip}`,
      });
    } catch (e) {
      calendarNote = `Saved in the app, but the Google Calendar entry didn't update: ${e instanceof Error ? e.message : String(e)}. Fix it there too.`;
      await db().query(`UPDATE bookings SET error = $2 WHERE id = $1`, [v.id, calendarNote]).catch(() => {});
    }
  } else if (v.status === "booked" && !s.googleCalendarId) {
    calendarNote = "Saved in the app. No Google calendar is connected for this store, so no calendar entry changed. If it is on the Clover calendar, update it there too.";
  }
  let emailed = false;
  if (o.notify) {
    const when = `${new Date(v.starts_at).toLocaleString("en-US", { timeZone: s.timeZone, weekday: "long", month: "long", day: "numeric" })} at ${zonedClock(new Date(v.starts_at).getTime(), s.timeZone)}`;
    const mail = await sendEmail(visitDetailsUpdated({ storeName: v.name, firstName: f.firstName, email: f.email, changes: changes.filter((c) => c.key !== "details"), whenLabel: when, phone: s.phone, replyTo: s.notifyEmail }), senderFor(v.name, s.mailFrom));
    emailed = mail.sent;
  }
  await db().query(`INSERT INTO events (type, detail) VALUES ('visit_edited', $1)`, [JSON.stringify({ booking: v.id, fields: changes.map((c) => c.key), emailed })]).catch(() => {});
  return { ok: true, label: "Saved", emailed, calendarNote, changed: changes.length };
}
