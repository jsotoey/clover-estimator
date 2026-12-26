import * as webpush from "web-push";
import { db } from "./db";

/** The one key pair that signs our alerts. Made the first time it's needed and kept in the database, so there is nothing to paste anywhere. */
export async function pushKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const have = await db().query(`SELECT public_key, private_key FROM push_keys WHERE id = 1`);
  if (have.rows[0]) return { publicKey: have.rows[0].public_key, privateKey: have.rows[0].private_key };
  const k = webpush.generateVAPIDKeys();
  await db().query(`INSERT INTO push_keys (id, public_key, private_key) VALUES (1,$1,$2) ON CONFLICT (id) DO NOTHING`, [k.publicKey, k.privateKey]);
  const r = await db().query(`SELECT public_key, private_key FROM push_keys WHERE id = 1`);
  return { publicKey: r.rows[0].public_key, privateKey: r.rows[0].private_key };
}

export interface Alert { title: string; body: string; url?: string; urgent?: boolean; tag?: string }

/** Send an alert to every phone this store turned alerts on for. Dead ones (app removed) are dropped. Never throws. */
export async function pushToStore(merchantId: number, alert: Alert): Promise<{ sent: number; removed: number }> {
  try {
    const subs = await db().query(`SELECT endpoint, p256dh, auth FROM push_subs WHERE merchant_id = $1`, [merchantId]);
    if (!subs.rows.length) return { sent: 0, removed: 0 };
    const k = await pushKeys();
    const opts = { vapidDetails: { subject: process.env.PUSH_SUBJECT || "mailto:hello@getfixro.com", publicKey: k.publicKey, privateKey: k.privateKey }, TTL: alert.urgent ? 3600 : 86400, urgency: (alert.urgent ? "high" : "normal") as "high" | "normal" };
    const payload = JSON.stringify({ title: alert.title.slice(0, 120), body: alert.body.slice(0, 300), url: alert.url || "/calls", tag: alert.tag, urgent: !!alert.urgent });
    let sent = 0, removed = 0;
    await Promise.all(subs.rows.map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, opts); sent++; }
      catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { removed++; await db().query(`DELETE FROM push_subs WHERE endpoint = $1`, [s.endpoint]).catch(() => {}); }
        else console.error("push not sent:", code ?? e);
      }
    }));
    return { sent, removed };
  } catch (e) { console.error("push failed:", e); return { sent: 0, removed: 0 }; }
}
