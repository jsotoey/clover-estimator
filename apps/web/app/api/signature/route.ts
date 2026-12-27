import { bookingSettings } from "@ce/core";
import { db } from "@/lib/db";
import { getSession, unauthorized } from "@/lib/session";

/**
 * The store's own message settings, editable by whoever is signed in to that store (not just the admin):
 * the signature on customer emails and drafted texts, the phone number customers are told to call, the website,
 * and how many hours before a visit customers can still cancel or move it themselves. Nothing else can be changed here.
 */
const FIELDS = ["signature", "phone", "websiteUrl", "changeHours", "shopHours", "reviewUrl", "reviewAuto"] as const;

export async function GET() {
  const s = await getSession();
  if (!s) return unauthorized();
  const { rows } = await db().query<{ booking: unknown; name: string }>(`SELECT booking, name FROM merchants WHERE id = $1`, [s.merchant.id]);
  const b = bookingSettings(rows[0]?.booking);
  return Response.json({ signature: b.signature, phone: b.phone, websiteUrl: b.websiteUrl, changeHours: b.changeHours, shopHours: b.shopHours.join("\n"), reviewUrl: b.reviewUrl ?? "", reviewAuto: b.reviewAuto, storeName: rows[0]?.name ?? "" }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return unauthorized();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const change: Record<string, unknown> = {};
  for (const k of FIELDS) if (k in body) change[k] = body[k];
  if (typeof change.phone === "string" && change.phone.trim() && !/\d{10}/.test(change.phone.replace(/\D/g, ""))) return Response.json({ error: "That phone number looks short. Include the area code." }, { status: 400 });
  if (typeof change.websiteUrl === "string" && change.websiteUrl.trim() && !/^https:\/\/\S+\.\S+$/.test(change.websiteUrl.trim())) return Response.json({ error: "The website should start with https://" }, { status: 400 });
  if (typeof change.reviewUrl === "string" && change.reviewUrl.trim() && !/^https:\/\/\S+\.\S+$/.test(change.reviewUrl.trim())) return Response.json({ error: "The review link should start with https://" }, { status: 400 });
  if (change.reviewAuto === true && !(typeof change.reviewUrl === "string" ? change.reviewUrl.trim() : bookingSettings((await db().query(`SELECT booking FROM merchants WHERE id = $1`, [s.merchant.id])).rows[0]?.booking).reviewUrl)) return Response.json({ error: "Add your Google review link before turning on automatic requests." }, { status: 400 });
  if (typeof change.signature === "string" && change.signature.length > 500) return Response.json({ error: "Keep the signature under 500 characters." }, { status: 400 });
  if ("changeHours" in change) { const n = Number(change.changeHours); if (!Number.isFinite(n) || n < 0 || n > 168) return Response.json({ error: "Hours should be between 0 and 168." }, { status: 400 }); change.changeHours = n; }
  if (typeof change.shopHours === "string") change.shopHours = change.shopHours.split(/\r?\n/);
  const { rows } = await db().query<{ booking: unknown }>(`SELECT booking FROM merchants WHERE id = $1`, [s.merchant.id]);
  const cur = rows[0]?.booking && typeof rows[0].booking === "object" ? (rows[0].booking as Record<string, unknown>) : {};
  const next = bookingSettings({ ...cur, ...change });
  await db().query(`UPDATE merchants SET booking = $2::jsonb WHERE id = $1`, [s.merchant.id, JSON.stringify(next)]);
  return Response.json({ ok: true, signature: next.signature, phone: next.phone, websiteUrl: next.websiteUrl, changeHours: next.changeHours, shopHours: next.shopHours.join("\n"), reviewUrl: next.reviewUrl ?? "", reviewAuto: next.reviewAuto });
}
