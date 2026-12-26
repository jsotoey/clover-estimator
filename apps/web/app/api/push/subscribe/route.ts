import { db } from "@/lib/db";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";
const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Turn alerts on for this phone (POST) or off (DELETE). Tied to the store they are signed into. */
export async function POST(req: Request) {
  const sess = await getSession();
  if (!sess) return Response.json({ error: "sign in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = s(b.endpoint, 1000), p256dh = s(b.keys?.p256dh, 300), auth = s(b.keys?.auth, 100);
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return Response.json({ error: "bad subscription" }, { status: 400 });
  await db().query(
    `INSERT INTO push_subs (merchant_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4)
     ON CONFLICT (endpoint) DO UPDATE SET merchant_id = EXCLUDED.merchant_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [sess.merchant.id, endpoint, p256dh, auth]);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const sess = await getSession();
  if (!sess) return Response.json({ error: "sign in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { endpoint?: unknown };
  await db().query(`DELETE FROM push_subs WHERE endpoint = $1 AND merchant_id = $2`, [s(b.endpoint, 1000), sess.merchant.id]);
  return Response.json({ ok: true });
}
