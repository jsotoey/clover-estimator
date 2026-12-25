import { bookingSettings, fullAddress, visitFollowUpNotice } from "@ce/core";
import { db } from "@/lib/db";
import { publicOrigin } from "@/lib/origin";
import { sendEmail, senderFor } from "@/lib/mail";

/**
 * After a visit ends with nobody saying how it went, email the shop once: "How did it go?" with a button to start the estimate.
 * Only visits that ended 20 minutes to 24 hours ago, so old records never fire; skips visits that already have an outcome or an estimate.
 * Runs with the 5-minute calendar check; the claim-then-send update keeps two runs from sending twice.
 */
export async function checkVisitFollowUps(): Promise<number> {
  const origin = publicOrigin();
  if (!origin) return 0;
  const { rows } = await db().query<{
    id: string; starts_at: Date; minutes: number; first_name: string; last_name: string; phone: string; street: string; unit: string | null;
    city: string; zip: string; project_type: string; name: string; booking: unknown;
  }>(
    `SELECT b.id, b.starts_at, b.minutes, b.first_name, b.last_name, b.phone, b.street, b.unit, b.city, b.zip, b.project_type, m.name, m.booking
       FROM bookings b JOIN merchants m ON m.id = b.merchant_id
      WHERE b.status = 'booked' AND b.outcome IS NULL AND b.estimate_id IS NULL AND b.followup_sent_at IS NULL
        AND m.active AND m.booking->>'enabled' = 'true'
        AND b.starts_at + (b.minutes * interval '1 minute') BETWEEN now() - interval '24 hours' AND now() - interval '20 minutes'
      LIMIT 20`);
  let sent = 0;
  for (const r of rows) {
    const claim = await db().query(`UPDATE bookings SET followup_sent_at = now() WHERE id = $1 AND followup_sent_at IS NULL`, [r.id]);
    if (!claim.rowCount) continue;
    const s = bookingSettings(r.booking);
    const n = visitFollowUpNotice({
      storeName: r.name, s, who: `${r.first_name} ${r.last_name}`.trim(), phone: r.phone,
      address: fullAddress({ street: r.street, unit: r.unit ?? undefined, city: r.city, zip: r.zip }), projectType: r.project_type,
      startIso: new Date(r.starts_at).toISOString(), startUrl: `${origin}/new?visit=${r.id}`,
    });
    if (!n) continue; // no shop email set: nothing to send, and it stays marked so it isn't retried
    const mail = await sendEmail(n, senderFor(r.name, s.mailFrom));
    if (!mail.sent) await db().query(`UPDATE bookings SET followup_sent_at = NULL WHERE id = $1`, [r.id]).catch(() => {});
    else sent++;
    await db().query(`INSERT INTO events (type, detail) VALUES ('visit_followup', $1)`, [JSON.stringify({ booking: r.id, email: mail })]).catch(() => {});
  }
  return sent;
}
