import { bookingSettings, scheduleInvite } from "@ce/core";
import { db } from "@/lib/db";
import { publicOrigin } from "@/lib/origin";
import { sendEmail, senderFor } from "@/lib/mail";

/**
 * Once a deposit is paid at a store where the customer picks the install date, email them the link (once).
 * The claim-then-send update keeps two runs from sending twice; a failed send releases the claim to retry next run.
 * Runs with the 5-minute calendar check.
 */
export async function checkScheduleInvites(): Promise<number> {
  const origin = publicOrigin();
  if (!origin) return 0;
  const { rows } = await db().query<{ id: string; earliest_date: string; name: string; booking: unknown; estimate: { customer?: { name?: string; email?: string } } | null }>(
    `SELECT i.id, to_char(i.earliest_date, 'YYYY-MM-DD') AS earliest_date, m.name, m.booking, e.estimate
       FROM installs i JOIN merchants m ON m.id = i.merchant_id JOIN estimates e ON e.id = i.estimate_id
      WHERE i.status = 'awaiting_customer' AND i.schedule_invite_sent_at IS NULL AND m.customer_schedules AND m.active
      LIMIT 20`);
  let sent = 0;
  for (const r of rows) {
    const email = r.estimate?.customer?.email;
    if (!email) continue;
    const claim = await db().query(`UPDATE installs SET schedule_invite_sent_at = now() WHERE id = $1 AND schedule_invite_sent_at IS NULL`, [r.id]);
    if (!claim.rowCount) continue;
    const s = bookingSettings(r.booking);
    const mail = await sendEmail(
      scheduleInvite({ storeName: r.name, firstName: (r.estimate?.customer?.name ?? "").split(" ")[0], email, earliest: r.earliest_date, url: `${origin}/schedule/${r.id}`, phone: s.phone, replyTo: s.notifyEmail }),
      senderFor(r.name, s.mailFrom));
    if (!mail.sent) await db().query(`UPDATE installs SET schedule_invite_sent_at = NULL WHERE id = $1`, [r.id]).catch(() => {});
    else sent++;
    await db().query(`INSERT INTO events (type, detail) VALUES ('schedule_invite', $1)`, [JSON.stringify({ install: r.id, email: mail })]).catch(() => {});
  }
  return sent;
}
