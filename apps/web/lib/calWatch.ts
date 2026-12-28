import { db } from "@/lib/db";
import { ensureWatch, syncStore } from "@/lib/calSync";
import { googleConfigured } from "@/lib/gcal";
import { publicOrigin } from "@/lib/origin";
import { checkVisitFollowUps } from "@/lib/visitFollowUp";
import { checkScheduleInvites } from "@/lib/scheduleInvite";

/** Every 5 minutes: renew Google's subscription if it's running out, and catch up on anything its call missed. */
export async function checkCalendars(): Promise<void> {
  await checkVisitFollowUps().catch((e) => console.error("visit follow-up check failed", e));
  await checkScheduleInvites().catch((e) => console.error("schedule invite check failed", e));
  if (!googleConfigured()) return;
  const { rows } = await db().query<{ id: number; cal: string }>(
    `SELECT id, booking->>'googleCalendarId' AS cal FROM merchants WHERE active AND booking->>'googleCalendarId' IS NOT NULL AND booking->>'enabled' = 'true'`);
  const origin = publicOrigin();
  for (const r of rows) {
    try {
      await ensureWatch(r.id, r.cal, origin);
      await syncStore(r.id, origin);
    } catch (e) { console.error("calendar check failed for store", r.id, e); }
  }
}

let started = false;
export function startCalendarWatch(): void {
  if (started) return;
  started = true;
  const run = () => checkCalendars().catch((e) => console.error("calendar check failed", e));
  setTimeout(run, 20_000);
  setInterval(run, 5 * 60_000).unref?.();
}
