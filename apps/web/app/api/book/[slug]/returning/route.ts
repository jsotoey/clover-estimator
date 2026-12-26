import { db } from "@/lib/db";
import { bookingStore } from "@/lib/booking";

/**
 * "Same address as last time?" (only for stores that switch it on).
 *   GET  ?phone=  -> masked addresses only (house number hidden), each with an id. No name, no email.
 *   POST {phone, id} -> the full address and name for that one pick, only if the id belongs to that phone.
 * Light per-visitor limit so it can't be used to browse numbers.
 */
export const dynamic = "force-dynamic";
const hits = new Map<string, { n: number; t: number }>();

function limited(req: Request): boolean {
  const ip = (req.headers.get("x-forwarded-for") ?? "x").split(",")[0].trim();
  const now = Date.now();
  const h = hits.get(ip);
  if (h && now - h.t < 60_000 && h.n >= 8) return true;
  hits.set(ip, h && now - h.t < 60_000 ? { n: h.n + 1, t: h.t } : { n: 1, t: now });
  if (hits.size > 5000) hits.clear();
  return false;
}
const tenDigits = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const mask = (street: string) => street.replace(/^\s*\d+[A-Za-z]?(?=\s)/, "••••");
const SQL_BY_PHONE = `FROM bookings WHERE merchant_id = $1 AND status NOT IN ('cancelled','failed') AND regexp_replace(phone, '\\D', '', 'g') ~ ($2 || '$')`;

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (limited(req)) return Response.json({ found: false }, { status: 429 });
  const store = await bookingStore((await ctx.params).slug);
  const d = tenDigits(new URL(req.url).searchParams.get("phone"));
  if (!store || !store.settings.returningLookup || d.length !== 10) return Response.json({ found: false });
  const { rows } = await db().query(
    `SELECT id, street, unit, city, zip ${SQL_BY_PHONE} ORDER BY created_at DESC LIMIT 12`, [store.id, d]);
  const seen = new Set<string>(), options: { id: string; masked: string }[] = [];
  for (const r of rows) {
    const k = `${r.street}|${r.unit ?? ""}|${r.city}|${r.zip}`.toLowerCase();
    if (seen.has(k) || options.length >= 3) continue;
    seen.add(k); options.push({ id: r.id, masked: `${mask(r.street)}, ${r.city} ${r.zip}` });
  }
  return Response.json({ found: options.length > 0, options }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (limited(req)) return Response.json({ found: false }, { status: 429 });
  const store = await bookingStore((await ctx.params).slug);
  const b = (await req.json().catch(() => ({}))) as { phone?: string; id?: string };
  const d = tenDigits(b.phone);
  if (!store || !store.settings.returningLookup || d.length !== 10 || !/^[0-9a-f-]{36}$/i.test(String(b.id ?? ""))) return Response.json({ found: false });
  const { rows } = await db().query(
    `SELECT first_name, last_name, street, unit, city, zip ${SQL_BY_PHONE} AND id = $3::uuid LIMIT 1`, [store.id, d, b.id]);
  if (!rows[0]) return Response.json({ found: false });
  const r = rows[0];
  return Response.json({ found: true, firstName: r.first_name, lastName: r.last_name, street: r.street, unit: r.unit ?? "", city: r.city, zip: r.zip }, { headers: { "cache-control": "no-store" } });
}
