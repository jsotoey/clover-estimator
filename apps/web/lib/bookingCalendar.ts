import { db } from "@/lib/db";
import { bookingSettings, cleanShares } from "@ce/core";
import { ensureWatch, syncStore } from "@/lib/calSync";
import { createVisitCalendar, shareCalendar, googleConfigured, type CalShare } from "@/lib/gcal";

export interface CalendarSetup {
  ok: boolean;
  created?: boolean;
  calendarId?: string;
  shared?: string[];
  watch?: unknown;
  sync?: unknown;
  error?: string;
}

/**
 * Give a store its booking calendar. The calendar is owned by our Google service account, so the store's own
 * Workspace sharing rules don't matter. Safe to run again: it reuses the calendar it already made and only adds the
 * shares. Used by the "Create the booking calendar" button and automatically when a store turns booking on.
 */
export async function ensureBookingCalendar(id: number, origin: string | null, extraShares: CalShare[] = []): Promise<CalendarSetup> {
  if (!googleConfigured()) return { ok: false, error: "Google Calendar isn't set up yet (GOOGLE_SERVICE_ACCOUNT_JSON in Railway)." };
  const { rows } = await db().query<{ name: string; booking: unknown }>(`SELECT name, booking FROM merchants WHERE id = $1`, [id]);
  if (!rows[0]) return { ok: false, error: "Store not found." };
  const settings = bookingSettings(rows[0].booking);
  const shares = cleanShares([...settings.calendarShares, ...extraShares]);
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
    const watch = await ensureWatch(id, cal, origin).catch((e) => `failed: ${e instanceof Error ? e.message : e}`);
    const sync = await syncStore(id, origin).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    return { ok: true, created, calendarId: cal, shared: shares.map((x) => x.email), watch, sync };
  } catch (e) {
    console.error("booking calendar setup failed", e);
    return { ok: false, error: e instanceof Error ? e.message : "Could not set up the calendar." };
  }
}
