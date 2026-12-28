import { validInstallPick, niceDate } from "@ce/core";
import { db } from "@/lib/db";

/**
 * The customer's install-date link (/schedule/<install id>). It only works after the deposit is paid
 * (the install row doesn't exist before that) and while the install is still waiting for the customer's pick.
 * The date must be on or after the earliest date; the server checks it, not just the page.
 */
export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;
const todayNY = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function load(id: string) {
  return (await db().query<{ status: string; earliest: string; picked: string; name: string; first: string | null }>(
    `SELECT i.status, to_char(i.earliest_date,'YYYY-MM-DD') AS earliest, to_char(i.install_date,'YYYY-MM-DD') AS picked, m.name,
            split_part(e.estimate->'customer'->>'name', ' ', 1) AS first
       FROM installs i JOIN merchants m ON m.id = i.merchant_id JOIN estimates e ON e.id = i.estimate_id
      WHERE i.id = $1 AND m.customer_schedules`, [id])).rows[0];
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const r = await load(id);
  if (!r) return Response.json({ error: "Not found" }, { status: 404 });
  const today = todayNY();
  return Response.json({
    store: r.name, firstName: r.first ?? "", open: r.status === "awaiting_customer",
    min: r.earliest > today ? r.earliest : today, minLabel: niceDate(r.earliest > today ? r.earliest : today),
    picked: r.status === "awaiting_customer" ? null : r.picked, pickedLabel: r.status === "awaiting_customer" ? null : niceDate(r.picked),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const r = await load(id);
  if (!r) return Response.json({ error: "Not found" }, { status: 404 });
  if (r.status !== "awaiting_customer") return Response.json({ error: "Your date is already set. Call or text us to change it." }, { status: 409 });
  const b = (await req.json().catch(() => ({}))) as { date?: unknown };
  const v = validInstallPick(b.date, r.earliest, todayNY());
  if (!v.ok) return Response.json({ error: v.error }, { status: 400 });
  // Claim it: only the first pick counts. 'to_book' hands it to the worker, which puts it on the Clover calendar as tentative.
  const upd = await db().query(
    `UPDATE installs SET install_date = $2, status = 'to_book', updated_at = now() WHERE id = $1 AND status = 'awaiting_customer'`, [id, v.date]);
  if (!upd.rowCount) return Response.json({ error: "Your date is already set. Call or text us to change it." }, { status: 409 });
  await db().query(`INSERT INTO events (type, detail) VALUES ('install_picked', $1)`, [JSON.stringify({ install: id, date: v.date })]).catch(() => {});
  return Response.json({ ok: true, label: niceDate(v.date) });
}
