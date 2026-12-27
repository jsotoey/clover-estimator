import { db } from "@/lib/db";
import { bookingStore } from "@/lib/booking";
import { sendEmail, senderFor } from "@/lib/mail";
import { codeMatches, grantValid, hashCode, makeGrant, newCode } from "@/lib/returning";
import { RETURNING_CODE_MINUTES, RETURNING_MAX_SENDS_PER_HOUR, RETURNING_MAX_TRIES, RETURNING_RESEND_SECONDS, isCodeShape, maskEmail, returningCodeEmail } from "@ce/core";

/**
 * "Welcome back" (only for stores that switch it on). A phone number alone never shows a name or address.
 *   GET  ?phone=                         -> { found, hint } where hint is a masked email ("m••••@gmail.com"). Nothing else.
 *   POST {phone, action:"send"}          -> emails a 6-digit code to the address on file (limits: 1/min, 5/hour per phone).
 *   POST {phone, action:"verify", code}  -> on a good code (10 min, 5 tries): { ok, grant, options } with the saved addresses.
 *   POST {phone, id, grant}              -> the full address and name for one pick, only with a valid grant for that phone.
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
const SQL_BY_PHONE = `FROM bookings WHERE merchant_id = $1 AND status NOT IN ('cancelled','failed') AND regexp_replace(phone, '\\D', '', 'g') ~ ($2 || '$')`;

const LATEST = `SELECT email FROM bookings WHERE merchant_id = $1 AND status NOT IN ('cancelled','failed') AND regexp_replace(phone, '\\D', '', 'g') ~ ($2 || '$') ORDER BY created_at DESC LIMIT 1`;

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (limited(req)) return Response.json({ found: false }, { status: 429 });
  const store = await bookingStore((await ctx.params).slug);
  const d = tenDigits(new URL(req.url).searchParams.get("phone"));
  if (!store || !store.settings.returningLookup || d.length !== 10) return Response.json({ found: false });
  const { rows } = await db().query(LATEST, [store.id, d]);
  const email = rows[0]?.email as string | undefined;
  return Response.json({ found: !!email, hint: email ? maskEmail(email) : "" }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (limited(req)) return Response.json({ found: false }, { status: 429 });
  const store = await bookingStore((await ctx.params).slug);
  const b = (await req.json().catch(() => ({}))) as { phone?: string; id?: string; action?: string; code?: string; grant?: string };
  const d = tenDigits(b.phone);
  if (!store || !store.settings.returningLookup || d.length !== 10) return Response.json({ found: false });

  if (b.action === "send") {
    const { rows } = await db().query(LATEST, [store.id, d]);
    const email = rows[0]?.email as string | undefined;
    if (!email) return Response.json({ sent: false });
    const recent = await db().query(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS hour,
              count(*) FILTER (WHERE created_at > now() - make_interval(secs => $3))::int AS recent
       FROM returning_codes WHERE merchant_id = $1 AND phone10 = $2`, [store.id, d, RETURNING_RESEND_SECONDS]);
    if (recent.rows[0].recent > 0) return Response.json({ sent: false, wait: true });
    if (recent.rows[0].hour >= RETURNING_MAX_SENDS_PER_HOUR) return Response.json({ sent: false, tooMany: true });
    const code = newCode();
    await db().query(
      `INSERT INTO returning_codes (merchant_id, phone10, code_hash, expires_at) VALUES ($1,$2,$3, now() + make_interval(mins => $4))`,
      [store.id, d, hashCode(code, store.id, d), RETURNING_CODE_MINUTES]);
    const r = await sendEmail(returningCodeEmail({ to: email, storeName: store.name, code }), senderFor(store.name, store.settings.mailFrom));
    return Response.json({ sent: r.sent, hint: maskEmail(email) }, { headers: { "cache-control": "no-store" } });
  }

  if (b.action === "verify") {
    if (!isCodeShape(b.code)) return Response.json({ ok: false });
    const { rows } = await db().query(
      `SELECT id, code_hash, attempts FROM returning_codes
       WHERE merchant_id = $1 AND phone10 = $2 AND NOT used AND expires_at > now() ORDER BY created_at DESC LIMIT 1`, [store.id, d]);
    const c = rows[0];
    if (!c || c.attempts >= RETURNING_MAX_TRIES) return Response.json({ ok: false, expired: true });
    if (!codeMatches(b.code, c.code_hash, store.id, d)) {
      await db().query(`UPDATE returning_codes SET attempts = attempts + 1 WHERE id = $1`, [c.id]);
      return Response.json({ ok: false });
    }
    await db().query(`UPDATE returning_codes SET used = true WHERE id = $1`, [c.id]);
    const { rows: addr } = await db().query(
      `SELECT id, street, unit, city, zip ${SQL_BY_PHONE} ORDER BY created_at DESC LIMIT 12`, [store.id, d]);
    const seen = new Set<string>(), options: { id: string; label: string }[] = [];
    for (const r of addr) {
      const k = `${r.street}|${r.unit ?? ""}|${r.city}|${r.zip}`.toLowerCase();
      if (seen.has(k) || options.length >= 3) continue;
      seen.add(k); options.push({ id: r.id, label: `${r.street}${r.unit ? ` ${r.unit}` : ""}, ${r.city} ${r.zip}` });
    }
    return Response.json({ ok: true, grant: makeGrant(store.id, d), options }, { headers: { "cache-control": "no-store" } });
  }

  if (!grantValid(b.grant, store.id, d) || !/^[0-9a-f-]{36}$/i.test(String(b.id ?? ""))) return Response.json({ found: false });
  const { rows } = await db().query(
    `SELECT first_name, last_name, email, street, unit, city, zip ${SQL_BY_PHONE} AND id = $3::uuid LIMIT 1`, [store.id, d, b.id]);
  if (!rows[0]) return Response.json({ found: false });
  const r = rows[0];
  return Response.json({ found: true, firstName: r.first_name, lastName: r.last_name, email: r.email, street: r.street, unit: r.unit ?? "", city: r.city, zip: r.zip }, { headers: { "cache-control": "no-store" } });
}
