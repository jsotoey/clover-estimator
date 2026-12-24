import type { CalEvent } from "@/lib/gcal";

/** What a calendar event says about a booking (kept free of database code so it can be tested). */
export type Change =
  | { action: "none" }
  | { action: "cancel" }
  | { action: "move"; startsAt: number; minutes: number }
  | { action: "resize"; minutes: number };

export function planChange(b: { status: string; startsAt: number; minutes: number }, ev: Pick<CalEvent, "status" | "start" | "end">, now = Date.now()): Change {
  if (b.status === "cancelled") return { action: "none" };
  if (ev.status === "cancelled") return b.startsAt < now - 3600_000 ? { action: "none" } : { action: "cancel" };
  const s = ev.start?.dateTime, e = ev.end?.dateTime;
  if (!s) return { action: "none" }; // all-day entries aren't visits
  const start = Date.parse(s);
  if (!Number.isFinite(start) || start < now - 24 * 3600_000) return { action: "none" };
  const len = e ? Math.round((Date.parse(e) - start) / 60_000) : b.minutes;
  const minutes = len >= 15 && len <= 240 ? len : b.minutes;
  if (Math.abs(start - b.startsAt) >= 60_000) return { action: "move", startsAt: start, minutes };
  return minutes !== b.minutes ? { action: "resize", minutes } : { action: "none" };
}

