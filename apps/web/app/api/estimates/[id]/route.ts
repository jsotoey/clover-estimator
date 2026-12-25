import { db, getEstimate } from "@/lib/db";
import { splitInvoices, type Estimate, type PricingResult } from "@ce/core";
import { getSession, unauthorized, ownsEstimate } from "@/lib/session";
import { chatState } from "@/lib/chatState";

/** Status for the review card / banner. The full conversation is not returned; drafts get their readable chat lines. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return unauthorized();
  const { id } = await ctx.params;
  if (!(await ownsEstimate(s, id))) return Response.json({ error: "Not found" }, { status: 404 });
  const e = await getEstimate(id);
  if (!e) return Response.json({ error: "Not found" }, { status: 404 });
  // While a Clover sign-in is open, the worker is busy with it; say so instead of "putting it into Clover".
  const login = await db().query(`SELECT 1 FROM clover_login WHERE status IN ('requested','active') AND merchant_id = $1 LIMIT 1`, [s.merchant.id]);
  // A really-sent estimate gets its deposit/balance invoices (amounts from the shared pricing code).
  const sentForReal = e.status === "sent" && !(e.error ?? "").startsWith("dry run");
  if (sentForReal && e.estimate && e.computed) {
    const est = e.estimate as Estimate;
    const split = splitInvoices((e.computed as PricingResult).subtotalCents, s.merchant.taxRate, est.taxable, est.deposit_percent);
    for (const [kind, p] of [["deposit", split.deposit], ["balance", split.balance]] as const) {
      if (!p) continue;
      await db().query(
        `INSERT INTO invoices (estimate_id, kind, subtotal_cents, tax_cents, total_cents) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (estimate_id, kind) DO NOTHING`,
        [id, kind, p.subtotalCents, p.taxCents, p.totalCents]
      );
    }
  }
  const inv = sentForReal
    ? (await db().query(
        `SELECT i.kind, i.status, i.total_cents, i.pay_link, i.error, i.clover_invoice_number, i.updated_at, i.paid_at,
                to_jsonb(i) ->> 'checked_at' AS checked_at, to_jsonb(i) ->> 'paid_total_cents' AS paid_total_cents
         FROM invoices i WHERE i.estimate_id = $1 ORDER BY i.kind DESC`, [id]
      )).rows.map((r) => ({ kind: r.kind, status: r.status, totalCents: r.total_cents, payLink: r.pay_link, error: r.error, number: r.clover_invoice_number, updatedAt: r.updated_at, paidAt: r.paid_at,
        checkedAt: r.checked_at ?? null, paidTotalCents: r.paid_total_cents == null ? null : Number(r.paid_total_cents) }))
    : [];
  const meta = await db().query<{ accepted_at: string | null; sent_at: string | null; checked_at: string | null }>(`SELECT accepted_at, sent_at, checked_at FROM estimates WHERE id = $1`, [id]);
  // When the bot last looked at Clover for this job: the newest of the estimate's own check and its invoices'.
  const checkedAt = [meta.rows[0]?.checked_at, ...inv.map((i) => i.checkedAt)].filter((x): x is string => !!x).sort().pop() ?? null;
  // Does this store pencil in installs after a deposit? The "what happens next" text must match, or it promises a calendar entry that never comes.
  const installsOn = (await db().query<{ book_installs: boolean }>(`SELECT book_installs FROM merchants WHERE id = $1`, [s.merchant.id]).catch(() => ({ rows: [] }))).rows[0]?.book_installs ?? false;
  return Response.json({
    installsOn,
    sentForReal,
    acceptedAt: meta.rows[0]?.accepted_at ?? null,
    sentAt: meta.rows[0]?.sent_at ?? null,
    checkedAt,
    invoices: inv,
    install: (await db().query(
      `SELECT i.install_date::text AS "date", i.earliest_date::text AS "earliest", i.status, i.materials, i.error, c.name AS crew
       FROM installs i LEFT JOIN crews c ON c.id = i.crew_id WHERE i.estimate_id = $1`, [id]
    ).catch(() => ({ rows: [] }))).rows[0] ?? null,
    signInOpen: login.rowCount! > 0,
    id: e.id,
    status: e.status,
    estimate: e.estimate,
    computed: e.computed,
    cloverEstimateNumber: e.clover_estimate_number,
    error: e.error,
    screenshots: e.screenshot_urls,
    photos: e.photo_urls,
    ...(() => {
      if (!["drafting", "ready_for_review"].includes(e.status)) return { chat: [], ask: null };
      const c = chatState((e as { conversation?: unknown }).conversation);
      return { chat: c.lines, ask: c.ask };
    })(),
    updatedAt: (e as { updated_at?: string }).updated_at ?? null,
  });
}
