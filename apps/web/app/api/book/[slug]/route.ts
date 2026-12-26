import { checkBookingRequest, fitsHours, openSlots, zonedClock, zonedDate, type BookingRequest } from "@ce/core";
import { createBooking } from "@/lib/createBooking";
import { db } from "@/lib/db";
import { bookingStore, busyTimes } from "@/lib/booking";

/**
 * Public booking API (no sign-in: customers use it from the store's website).
 *   GET   the store's name, project types and open times for the next two weeks
 *   POST  book a visit (multipart form: the fields of BookingRequest + up to 3 photos)
 * Guards: slot re-checked inside a per-store lock, one booking per start time (unique index),
 * 3 bookings per hour per IP, a hidden "company" field that only bots fill in, photo size/type limits.
 */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const store = await bookingStore((await ctx.params).slug);
  if (!store) return Response.json({ error: "Online booking isn't available for this business." }, { status: 404 });
  const s = store.settings;
  return Response.json({
    name: store.name, service: s.service, phone: s.phone, changeHours: s.changeHours, website: s.websiteUrl, hours: s.shopHours, minutes: s.minutes, projectTypes: s.projectTypes,
    days: openSlots(s, Date.now(), await busyTimes(store.id)),
  }, { headers: { "cache-control": "no-store" } });
}

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const store = await bookingStore((await ctx.params).slug);
  if (!store) return Response.json({ error: "Online booking isn't available for this business." }, { status: 404 });
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Something went wrong sending the form. Try again." }, { status: 400 });

  const str = (k: string) => String(form.get(k) ?? "").trim();
  const b: BookingRequest = {
    firstName: str("firstName"), lastName: str("lastName"), email: str("email").toLowerCase(), phone: str("phone"),
    street: str("street"), unit: str("unit") || undefined, city: str("city"), zip: str("zip"),
    projectType: str("projectType"), details: str("details"), start: str("start"),
  };
  // Check the form first (before anything reads the time), so a bad entry gets a plain answer.
  const problems = checkBookingRequest(b);
  if (!store.settings.projectTypes.includes(b.projectType)) problems.push("Pick what the project is.");
  if (problems.length) return Response.json({ error: problems[0], problems }, { status: 400 });
  if (!fitsHours(store.settings, Date.parse(b.start)))
    return Response.json({ error: "That time runs past our visit hours. Please pick an earlier time." }, { status: 400 });

  const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0).slice(0, MAX_PHOTOS);
  for (const f of photos) {
    if (!["image/jpeg", "image/png"].includes(f.type)) return Response.json({ error: "Photos need to be JPG or PNG." }, { status: 400 });
    if (f.size > MAX_PHOTO_BYTES) return Response.json({ error: "One of the photos is too big (6 MB max)." }, { status: 400 });
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const confirmation = {
    date: zonedDate(Date.parse(b.start), store.settings.timeZone),
    time: zonedClock(Date.parse(b.start), store.settings.timeZone),
    minutes: store.settings.minutes,
  };
  // Bots fill in every field, including the hidden one. Pretend it worked.
  if (str("company")) return Response.json({ ok: true, ...confirmation });
  if (ip) {
    const { rows } = await db().query<{ n: string }>(
      `SELECT count(*) AS n FROM bookings WHERE ip = $1 AND created_at > now() - interval '1 hour'`, [ip]);
    if (Number(rows[0].n) >= 3) return Response.json({ error: "Too many bookings from this connection. Please call us instead." }, { status: 429 });
  }

  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const r = await createBooking(store, b, {
    ip, textConsent: str("consent") === "yes", photos, appOrigin: host ? `https://${host}` : new URL(req.url).origin,
  });
  if (!r.ok) return Response.json({ error: r.error, problems: r.problems }, { status: r.status });
  return Response.json(r);
}
