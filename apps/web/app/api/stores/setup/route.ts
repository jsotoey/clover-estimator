import { bookingSettings, senderDomain, setupSteps, setupSummary, type SetupFacts } from "@ce/core";
import { db } from "@/lib/db";
import { calendarReachable, googleConfigured } from "@/lib/gcal";
import { ensureMerchants, getSession, unauthorized } from "@/lib/session";

/** Resend's view of a sending domain. Best effort: any trouble comes back as "unknown", never an error. */
async function resendDomainStatus(domain: string | null): Promise<SetupFacts["email"]["domainStatus"]> {
  const key = process.env.RESEND_API_KEY?.trim().replace(/^["']|["']$/g, "");
  if (!domain || !key) return "not_checked";
  try {
    const r = await fetch("https://api.resend.com/domains", { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6_000) });
    if (!r.ok) return "unknown";
    const j = (await r.json().catch(() => ({}))) as { data?: { name?: string; status?: string }[] };
    const hit = j.data?.find((d) => d.name?.toLowerCase() === domain);
    if (!hit) return "failed";
    return hit.status === "verified" ? "verified" : hit.status === "failed" ? "failed" : "pending";
  } catch { return "unknown"; }
}

/** Admin only, read only: how far along a store is, step by step. Changes nothing. */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  await ensureMerchants();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) return Response.json({ error: "Missing store id." }, { status: 400 });
  const { rows } = await db().query<{
    id: number; slug: string; name: string; deposit_percent: number; pin_hash: string | null; booking: unknown;
    bot_email: string | null; bot_paused: boolean | null; clover_store_ok: boolean | null; clover_signed_in: boolean | null;
    phone_assistant: boolean | null; phone_agent_id: string | null;
  }>(`SELECT id, slug, name, deposit_percent, pin_hash, booking, bot_email, bot_paused, clover_store_ok, clover_signed_in, phone_assistant, phone_agent_id FROM merchants WHERE id = $1`, [id]);
  const m = rows[0];
  if (!m) return Response.json({ error: "Store not found." }, { status: 404 });
  const bk = bookingSettings(m.booking);

  const [login, sync, calls] = await Promise.all([
    db().query<{ finished_at: string }>(`SELECT finished_at FROM clover_login WHERE merchant_id = $1 AND status = 'done' ORDER BY id DESC LIMIT 1`, [id]),
    db().query<{ channel_id: string | null; channel_expires: string | null }>(`SELECT channel_id, channel_expires FROM gcal_sync WHERE merchant_id = $1`, [id]),
    db().query<{ n: string }>(`SELECT count(*)::text AS n FROM calls WHERE merchant_id = $1`, [id]),
  ]);
  const watching = !!sync.rows[0]?.channel_id && (!sync.rows[0].channel_expires || new Date(sync.rows[0].channel_expires).getTime() > Date.now());
  const googleReady = googleConfigured();
  const reachable = bk.googleCalendarId ? await calendarReachable(bk.googleCalendarId) : null;
  const domain = senderDomain(bk.mailFrom);
  const resendConfigured = !!(process.env.RESEND_API_KEY?.trim() || process.env.POSTMARK_SERVER_TOKEN?.trim());

  const facts: SetupFacts = {
    now: Date.now(),
    clover: { botEmail: m.bot_email, paused: !!m.bot_paused, signedInAt: login.rows[0]?.finished_at ? new Date(login.rows[0].finished_at).toISOString() : null, signedInOk: m.clover_signed_in, storeOk: m.clover_store_ok },
    details: { name: m.name, depositPercent: m.deposit_percent, hasPin: !!m.pin_hash, notifyEmail: bk.notifyEmail },
    calendar: { googleReady, calendarId: bk.googleCalendarId, shares: bk.calendarShares, watching, busyCount: bk.busyCalendars.length, reachable },
    booking: { enabled: bk.enabled, slug: m.slug, openDays: Object.keys(bk.hours).length, minutes: bk.minutes, bufferMinutes: bk.bufferMinutes, noticeHours: bk.noticeHours, maxDays: bk.maxDays },
    email: { configured: resendConfigured, from: bk.mailFrom, domain, domainStatus: await resendDomainStatus(domain) },
    phone: { assistant: !!m.phone_assistant, agentId: m.phone_agent_id, keySet: !!process.env.AGENT_API_KEY?.trim(), calls: Number(calls.rows[0]?.n ?? 0) },
    live: { booking: bk.enabled, phone: !!m.phone_assistant, returning: bk.returningLookup },
  };
  const steps = setupSteps(facts);
  return Response.json({ store: { id: m.id, slug: m.slug, name: m.name }, steps, summary: setupSummary(steps) });
}
