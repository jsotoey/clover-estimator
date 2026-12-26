import { db } from "@/lib/db";
import { bookingStore } from "@/lib/booking";

/**
 * "Been here before?": a phone number in, the first name and up to 3 addresses used before out (newest first).
 * No email, no last name, no project details. Light per-visitor limit so it can't be used to browse numbers.
 */
export const dynamic = "force-dynamic";
const hits = new Map<string, { n: number; t: number }>();

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const ip = (req.headers.get("x-forwarded-for") ?? "x").split(",")[0].trim();
  const now = Date.now();
  const h = hits.get(ip);
  if (h && now - h.t < 60_000 && h.n >= 6) return Response.json({ found: false }, { status: 429 });
  hits.set(ip, h && now - h.t < 60_000 ? { n: h.n + 1, t: h.t } : { n: 1, t: now });
  if (hits.size > 5000) hits.clear();

  const store = await bookingStore((await ctx.params).slug);
  const d = (new URL(req.url).searchParams.get("phone") ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!store || d.length !== 10) return Response.json({ found: false });
  const { rows } = await db().query(
    `SELECT first_name, last_name, street, unit, city, zip FROM bookings
      WHERE merchant_id = $1 AND status NOT IN ('cancelled','failed') AND regexp_replace(phone, '\\D', '', 'g') ~ ($2 || '$')
      ORDER BY created_at DESC LIMIT 12`, [store.id, d]);
  if (!rows.length) return Response.json({ found: false });
  const seen = new Set<string>(), addresses: { street: string; unit: string; city: string; zip: string }[] = [];
  for (const r of rows) {
    const k = `${r.street}|${r.unit ?? ""}|${r.city}|${r.zip}`.toLowerCase();
    if (seen.has(k) || addresses.length >= 3) continue;
    seen.add(k); addresses.push({ street: r.street, unit: r.unit ?? "", city: r.city, zip: r.zip });
  }
  return Response.json({ found: true, firstName: rows[0].first_name, lastName: rows[0].last_name, addresses }, { headers: { "cache-control": "no-store" } });
}
