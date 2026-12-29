import { bookingSettings, jobPhrase, reviewRequestEmail } from "@ce/core";
import { db } from "@/lib/db";
import { sendEmail, senderFor } from "@/lib/mail";

export type ReviewResult = { ok: true } | { ok: false; reason: "no-link" | "no-email" | "already" | "mail"; detail?: string };

/**
 * Email the customer of a finished job one request for a Google review. Once per job: the row is claimed first
 * (unique on the estimate), so two clicks, or a click plus the automatic send, can't both go out. If the email
 * fails the claim is released so it can be tried again.
 */
export async function sendReviewRequest(merchantId: number, estimateId: string, source: "manual" | "auto"): Promise<ReviewResult> {
  const { rows } = await db().query<{ name: string; booking: unknown; customer: { name?: string; email?: string } | null; items: { description?: string }[] | null }>(
    `SELECT m.name, m.booking, e.estimate->'customer' AS customer, e.estimate->'line_items' AS items
       FROM estimates e JOIN merchants m ON m.id = e.merchant_id WHERE e.id = $1 AND e.merchant_id = $2`, [estimateId, merchantId]);
  const r = rows[0];
  if (!r) return { ok: false, reason: "no-email" };
  const s = bookingSettings(r.booking);
  const to = r.customer?.email?.trim() ?? "";
  if (!s.reviewUrl) return { ok: false, reason: "no-link" };
  const n = reviewRequestEmail({ storeName: r.name, s, to, firstName: (r.customer?.name ?? "").trim().split(/\s+/)[0] ?? "", job: jobPhrase(r.items) });
  if (!n) return { ok: false, reason: "no-email" };
  const claim = await db().query(
    `INSERT INTO review_requests (merchant_id, estimate_id, email, source) VALUES ($1,$2,$3,$4) ON CONFLICT (estimate_id) DO NOTHING`,
    [merchantId, estimateId, to, source]);
  if (!claim.rowCount) return { ok: false, reason: "already" };
  const mail = await sendEmail(n, senderFor(r.name, s.mailFrom));
  if (!mail.sent) {
    await db().query(`DELETE FROM review_requests WHERE estimate_id = $1`, [estimateId]).catch(() => {});
    return { ok: false, reason: "mail", detail: mail.reason };
  }
  await db().query(`INSERT INTO events (type, detail) VALUES ('review_request', $1)`, [JSON.stringify({ estimate: estimateId, source })]).catch(() => {});
  return { ok: true };
}

export const reviewMessage = (r: ReviewResult): string =>
  r.ok ? "Review request sent." :
  r.reason === "no-link" ? "Add your Google review link in settings first." :
  r.reason === "no-email" ? "There's no email on this customer." :
  r.reason === "already" ? "A review request already went to this customer." :
  "The email didn't send. Try again in a minute.";
