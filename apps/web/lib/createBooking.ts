import { checkBookingRequest, customerConfirmation, fitsHours, isOpen, visitLength, shopNotice, zonedClock, zonedDate, type BookingRequest } from "@ce/core";
import { sendEmail } from "@/lib/mail";
import { db } from "@/lib/db";
import { busyTimes, type bookingStore } from "@/lib/booking";

type Store = NonNullable<Awaited<ReturnType<typeof bookingStore>>>;
export type BookResult =
  | { ok: true; id: string; emailed: boolean; date: string; time: string; minutes: number }
  | { ok: false; status: number; error: string; problems?: string[] };

/**
 * Book a visit with the same rules everywhere (booking page and phone receptionist):
 * validate, re-check the time inside the store's lock, insert, then send the confirmation emails.
 */
export async function createBooking(store: Store, b: BookingRequest, opts: {
  ip?: string | null; textConsent?: boolean; photos?: File[]; appOrigin?: string;
}): Promise<BookResult> {
  const problems = checkBookingRequest(b);
  if (!store.settings.projectTypes.includes(b.projectType)) problems.push("Pick what the project is.");
  if (problems.length) return { ok: false, status: 400, error: problems[0], problems };
  if (!fitsHours(store.settings, Date.parse(b.start)))
    return { ok: false, status: 400, error: "That time runs past our visit hours. Please pick an earlier time." };

  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(91000000 + $1)`, [store.id]);
    if (!isOpen(store.settings, Date.now(), await busyTimes(store.id, client), new Date(b.start).toISOString())) {
      await client.query("ROLLBACK");
      return { ok: false, status: 409, error: "Sorry, that time was just taken. Please pick another." };
    }
    const ins = await client.query<{ id: string }>(
      `INSERT INTO bookings (merchant_id, starts_at, minutes, buffer_minutes, first_name, last_name, email, phone,
                             street, unit, city, zip, project_type, details, ip, text_consent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [store.id, b.start, visitLength(store.settings), store.settings.bufferMinutes, b.firstName, b.lastName, b.email, b.phone,
       b.street, b.unit ?? null, b.city, b.zip, b.projectType, b.details, opts.ip ?? null, !!opts.textConsent]);
    const id = ins.rows[0].id;
    for (const f of opts.photos ?? [])
      await client.query(
        `INSERT INTO files (booking_id, kind, name, content_type, data) VALUES ($1, 'photo', $2, $3, $4)`,
        [id, f.name.replace(/[^\w.-]/g, "_").slice(0, 80) || "photo.jpg", f.type, Buffer.from(await f.arrayBuffer())]);
    await client.query("COMMIT");
    // Confirmation now (the Clover calendar entry follows from the worker). Failures don't undo the booking.
    const results = await Promise.all([
      sendEmail(customerConfirmation({ id, storeName: store.name, s: store.settings, b })),
      ...[shopNotice({ storeName: store.name, s: store.settings, b, photos: opts.photos?.length ?? 0, appUrl: `${opts.appOrigin ?? ""}/visits` })]
        .filter((e) => e !== null).map((e) => sendEmail(e!)),
    ]);
    await db().query(`INSERT INTO events (type, detail) VALUES ('booking_emails', $1)`,
      [JSON.stringify({ booking: id, customer: results[0], shop: results[1] ?? null })]).catch(() => {});
    return {
      ok: true, id, emailed: results[0].sent,
      date: zonedDate(Date.parse(b.start), store.settings.timeZone), time: zonedClock(Date.parse(b.start), store.settings.timeZone),
      minutes: store.settings.minutes,
    };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "23505") return { ok: false, status: 409, error: "Sorry, that time was just taken. Please pick another." };
    console.error("booking failed", e);
    return { ok: false, status: 500, error: "Something went wrong saving the booking. Please try again or call us." };
  } finally {
    client.release();
  }
}
