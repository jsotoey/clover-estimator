import { randomBytes, randomUUID } from "node:crypto";
import { bookingSettings, customerCancelled, customerConfirmation, fullAddress, type BookingRequest } from "@ce/core";
import { db } from "@/lib/db";
import { changedEvents, googleConfigured, watchCalendar, type CalEvent } from "@/lib/gcal";
import { planChange } from "@/lib/calPlan";
import { sendEmail, senderFor } from "@/lib/mail";

/**
 * Google Calendar → app. The office edits visits in Google Calendar; this notices and keeps the booking (and the customer) in step:
 *   moved or delayed → the booking takes the new time and the customer gets a "your visit moved" email with an updated calendar file
 *   deleted/cancelled → the booking is cancelled, the slot reopens, and the customer gets a cancellation email
 *   made shorter or longer → the booking's length updates quietly
 * Google calls us the moment something changes (a "watch"), and a check every few minutes catches anything that call missed.
 */

interface Row {
  id: string; status: string; starts_at: Date; minutes: number; first_name: string; last_name: string; email: string; phone: string;
  street: string; unit: string | null; city: string; zip: string; project_type: string; details: string;
}

async function bookingFor(merchantId: number, ev: CalEvent): Promise<Row | null> {
  const bid = ev.extendedProperties?.private?.bookingId ?? "";
  const { rows } = await db().query<Row>(
    `SELECT id, status, starts_at, minutes, first_name, last_name, email, phone, street, unit, city, zip, project_type, details
       FROM bookings
      WHERE merchant_id = $1
        AND (id::text = $2 OR gcal_event_id = $3
             OR id::text = (SELECT detail::jsonb->>'booking' FROM events WHERE type = 'gcal_added' AND detail::jsonb->>'event' = $3 LIMIT 1))
      LIMIT 1`, [merchantId, bid, ev.id]);
  const r = rows[0] ?? null;
  if (r) await db().query(`UPDATE bookings SET gcal_event_id = $2 WHERE id = $1 AND gcal_event_id IS NULL`, [r.id, ev.id]).catch(() => {});
  return r;
}

const asRequest = (r: Row, startIso: string): BookingRequest => ({
  firstName: r.first_name, lastName: r.last_name, email: r.email, phone: r.phone, street: r.street, unit: r.unit ?? undefined,
  city: r.city, zip: r.zip, projectType: r.project_type, details: r.details, start: startIso,
});

/** Catch up one store with its calendar. Safe to run often and from two places at once (a lock keeps it to one). */
export async function syncStore(merchantId: number, origin: string | null): Promise<{ moved: number; cancelled: number; skipped?: string }> {
  const out = { moved: 0, cancelled: 0 };
  if (!googleConfigured()) return { ...out, skipped: "google not configured" };
  const client = await db().connect();
  try {
    const lock = await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock($1) AS ok`, [92_000_000 + merchantId]);
    if (!lock.rows[0].ok) return { ...out, skipped: "already running" };
    try {
      const m = await db().query<{ slug: string; name: string; booking: unknown }>(`SELECT slug, name, booking FROM merchants WHERE id = $1`, [merchantId]);
      if (!m.rows[0]) return { ...out, skipped: "no such store" };
      const s = bookingSettings(m.rows[0].booking);
      if (!s.googleCalendarId) return { ...out, skipped: "no calendar" };
      const st = await db().query<{ sync_token: string | null }>(`SELECT sync_token FROM gcal_sync WHERE merchant_id = $1`, [merchantId]);
      const { events, nextSyncToken } = await changedEvents(s.googleCalendarId, st.rows[0]?.sync_token ?? null);
      const from = senderFor(m.rows[0].name, s.mailFrom);
      for (const ev of events) {
        const row = await bookingFor(merchantId, ev);
        if (!row) continue; // not one of our bookings (the office's own entries just block time)
        const ch = planChange({ status: row.status, startsAt: new Date(row.starts_at).getTime(), minutes: row.minutes }, ev);
        if (ch.action === "none") continue;
        const startIso = new Date(row.starts_at).toISOString();
        if (ch.action === "resize") {
          await db().query(`UPDATE bookings SET minutes = $2, updated_at = now() WHERE id = $1`, [row.id, ch.minutes]);
        } else if (ch.action === "cancel") {
          await db().query(`UPDATE bookings SET status = 'cancelled', updated_at = now() WHERE id = $1`, [row.id]);
          const mail = await sendEmail(customerCancelled({
            id: row.id, storeName: m.rows[0].name, s, firstName: row.first_name, email: row.email, startIso, address: fullAddress({ street: row.street, unit: row.unit ?? undefined, city: row.city, zip: row.zip }),
            bookUrl: origin ? `${origin}/book/${m.rows[0].slug}` : undefined, sequence: Math.floor(Date.now() / 60_000),
          }), from);
          await db().query(`INSERT INTO events (type, detail) VALUES ('gcal_cancelled', $1)`, [JSON.stringify({ booking: row.id, email: mail })]).catch(() => {});
          out.cancelled++;
        } else {
          try {
            await db().query(`UPDATE bookings SET starts_at = $2, minutes = $3, status = 'booked', updated_at = now() WHERE id = $1`, [row.id, new Date(ch.startsAt).toISOString(), ch.minutes]);
          } catch (e) {
            if ((e as { code?: string }).code === "23505") { console.error("calendar move collides with another booking", row.id); continue; }
            throw e;
          }
          const mail = await sendEmail(customerConfirmation({
            id: row.id, storeName: m.rows[0].name, s, b: asRequest(row, new Date(ch.startsAt).toISOString()), variant: "moved", sequence: Math.floor(Date.now() / 60_000),
          }), from);
          await db().query(`INSERT INTO events (type, detail) VALUES ('gcal_moved', $1)`, [JSON.stringify({ booking: row.id, from: startIso, to: new Date(ch.startsAt).toISOString(), email: mail })]).catch(() => {});
          out.moved++;
        }
      }
      await db().query(
        `INSERT INTO gcal_sync (merchant_id, sync_token, synced_at) VALUES ($1, $2, now())
         ON CONFLICT (merchant_id) DO UPDATE SET sync_token = COALESCE($2, gcal_sync.sync_token), synced_at = now()`, [merchantId, nextSyncToken]);
      return out;
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1)`, [92_000_000 + merchantId]).catch(() => {});
    }
  } finally {
    client.release();
  }
}

/** Make sure Google is set to call us when this store's calendar changes (renewed before it runs out). */
export async function ensureWatch(merchantId: number, calendarId: string, origin: string | null): Promise<"ok" | "renewed" | "no-origin"> {
  if (!origin) return "no-origin";
  const cur = await db().query<{ channel_expires: Date | null }>(`SELECT channel_expires FROM gcal_sync WHERE merchant_id = $1`, [merchantId]);
  const exp = cur.rows[0]?.channel_expires;
  if (exp && new Date(exp).getTime() > Date.now() + 2 * 864e5) return "ok";
  const channelId = randomUUID(), token = randomBytes(24).toString("hex");
  const { expires } = await watchCalendar(calendarId, { channelId, token, address: `${origin}/api/gcal/notify` });
  await db().query(
    `INSERT INTO gcal_sync (merchant_id, channel_id, channel_token, channel_expires) VALUES ($1, $2, $3, $4)
     ON CONFLICT (merchant_id) DO UPDATE SET channel_id = $2, channel_token = $3, channel_expires = $4`, [merchantId, channelId, token, expires.toISOString()]);
  return "renewed";
}
