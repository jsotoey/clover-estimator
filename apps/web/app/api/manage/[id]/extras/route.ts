import { bookingSettings } from "@ce/core";
import { db } from "@/lib/db";
import { loadVisit } from "@/lib/visitChange";
import { sendEmail, senderFor } from "@/lib/mail";

/**
 * "Add photos and details" from the customer's private visit link (/manage/<booking id>).
 * Photos land in the same place as the ones taken at booking (shown on the visit in the staff app); the note is added to the job details.
 */
export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;
const MAX_TOTAL = 8;
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_NOTE = 1000;

async function limited(id: string): Promise<boolean> {
  const { rows } = await db().query<{ n: string }>(
    `SELECT count(*) AS n FROM events WHERE type = 'extras_try' AND detail::jsonb->>'booking' = $1 AND created_at > now() - interval '1 hour'`, [id]).catch(() => ({ rows: [{ n: "0" }] }));
  if (Number(rows[0].n) >= 20) return true;
  await db().query(`INSERT INTO events (type, detail) VALUES ('extras_try', $1)`, [JSON.stringify({ booking: id })]).catch(() => {});
  return false;
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const v = await loadVisit(id);
  if (!v) return Response.json({ error: "Not found" }, { status: 404 });
  if (v.status === "cancelled" || new Date(v.starts_at).getTime() < Date.now())
    return Response.json({ error: "This visit is over or cancelled." }, { status: 403 });
  if (await limited(id)) return Response.json({ error: "Too many tries. Please call or text us." }, { status: 429 });

  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "That didn't work. Please try again." }, { status: 400 });
  const note = String(form.get("note") ?? "").trim().slice(0, MAX_NOTE);
  const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!note && photos.length === 0) return Response.json({ error: "Add a photo or a note first." }, { status: 400 });
  for (const f of photos) {
    if (!["image/jpeg", "image/png"].includes(f.type)) return Response.json({ error: "Photos need to be JPG or PNG." }, { status: 400 });
    if (f.size > MAX_BYTES) return Response.json({ error: "One of the photos is too big (6 MB max)." }, { status: 400 });
  }
  const have = Number((await db().query<{ n: string }>(`SELECT count(*) AS n FROM files WHERE booking_id = $1 AND kind = 'photo'`, [id])).rows[0].n);
  if (have + photos.length > MAX_TOTAL) return Response.json({ error: `You can add up to ${MAX_TOTAL} photos in total.` }, { status: 400 });

  for (const f of photos)
    await db().query(`INSERT INTO files (booking_id, kind, name, content_type, data) VALUES ($1, 'photo', $2, $3, $4)`,
      [id, f.name.replace(/[^\w.-]/g, "_").slice(0, 80) || "photo.jpg", f.type, Buffer.from(await f.arrayBuffer())]);
  if (note) await db().query(`UPDATE bookings SET details = details || $2, updated_at = now() WHERE id = $1`, [id, `\n\nAdded later by the customer: ${note}`]);
  await db().query(`INSERT INTO events (type, detail) VALUES ('booking_extras', $1)`, [JSON.stringify({ booking: id, photos: photos.length, note: !!note })]).catch(() => {});

  // Tell the shop, so the estimator knows before the visit.
  const s = bookingSettings(v.booking);
  if (s.notifyEmail) {
    const who = `${v.first_name} ${v.last_name}`.trim();
    const text = [`${who} added details to their visit.`, photos.length ? `${photos.length} new photo${photos.length > 1 ? "s" : ""}.` : "", note ? `Note: ${note}` : "", "", "See it on the Visits screen in the app."].filter((x) => x !== "").join("\n");
    const html = `<p style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`;
    await sendEmail({ to: s.notifyEmail, subject: `${who} added photos or details`, text, html }, senderFor(v.name, s.mailFrom)).catch(() => {});
  }
  return Response.json({ ok: true, photos: have + photos.length });
}
