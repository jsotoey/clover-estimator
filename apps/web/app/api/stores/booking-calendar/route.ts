import { getSession, unauthorized } from "@/lib/session";
import { cleanShares } from "@ce/core";
import { publicOrigin } from "@/lib/origin";
import { ensureBookingCalendar } from "@/lib/bookingCalendar";
import type { CalShare } from "@/lib/gcal";

/**
 * Admin only: give a store its booking calendar (the logic lives in lib/bookingCalendar.ts). Safe to run again.
 * Body: { id, shares?: [{ email, role: "reader" | "writer" }] }
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { id?: number; shares?: CalShare[] };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Pick a store." }, { status: 400 });
  const r = await ensureBookingCalendar(id, publicOrigin(req), cleanShares(b.shares ?? []));
  if (!r.ok) return Response.json({ error: r.error }, { status: r.error === "Store not found." ? 404 : r.error?.startsWith("Google Calendar isn't") ? 400 : 502 });
  return Response.json({ ok: true, created: r.created, calendarId: r.calendarId, shared: r.shared, watch: r.watch, sync: r.sync });
}
