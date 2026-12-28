"use client";
import { useEffect, useState } from "react";
import { SectionLabel, btnPrimary, btnSecondary } from "./ui";

type Conn = { enabled: boolean; notifyEmail: string | null; mailFrom: string | null; googleCalendarId: string | null; calendarShares: { email: string; role: "reader" | "writer" }[]; busyCalendars: string[] };
const field = "h-11 w-full rounded-xl border border-edge bg-white px-3 text-[15px]";
const area = "w-full rounded-xl border border-edge bg-white p-3 text-[15px]";

/** Admin: where one store's emails go, who they come from, and which Google calendar its visits live on. Keys stay in Railway. */
export default function BookingConnections({ id }: { id: number }) {
  const [c, setC] = useState<Conn | null>(null);
  const [f, setF] = useState({ enabled: false, notifyEmail: "", mailFrom: "", shares: "", busy: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function fill(j: Conn) {
    setC(j);
    setF({ enabled: j.enabled === true, notifyEmail: j.notifyEmail ?? "", mailFrom: j.mailFrom ?? "", shares: j.calendarShares.map((s) => `${s.email}, ${s.role}`).join("\n"), busy: j.busyCalendars.join("\n") });
  }
  useEffect(() => {
    fetch(`/api/stores/booking-settings?id=${id}`, { cache: "no-store" }).then((r) => r.json()).then(fill).catch(() => {});
  }, [id]);
  if (!c) return <p className="py-3 text-sm text-muted">Loading…</p>;

  function parseShares(text: string): { shares: Conn["calendarShares"]; bad: string | null } {
    const shares: Conn["calendarShares"] = [];
    for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      const [email, role = "reader"] = line.split(/[\s,]+/);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (role !== "reader" && role !== "writer")) return { shares: [], bad: line };
      shares.push({ email, role });
    }
    return { shares, bad: null };
  }

  async function save() {
    const { shares, bad } = parseShares(f.shares);
    if (bad) return setMsg({ ok: false, text: `Check this line: "${bad}". Use: email, writer (or reader).` });
    setBusy(true); setMsg(null);
    const r = await fetch("/api/stores/booking-settings", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, booking: { enabled: f.enabled, notifyEmail: f.notifyEmail.trim(), mailFrom: f.mailFrom.trim(), calendarShares: shares, busyCalendars: f.busy.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) } }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: j.error ?? "Couldn't save" });
    fill({ ...j.booking });
    if (j.calendarNote) setMsg({ ok: false, text: j.calendarNote });
    else if (j.calendar) setMsg({ ok: true, text: `Saved. The booking calendar was ${j.calendar.created ? "created" : "checked"} and shared with ${j.calendar.shared?.length ?? 0} ${j.calendar.shared?.length === 1 ? "person" : "people"}.` });
    else setMsg({ ok: true, text: "Saved. Tap the calendar button to apply new sharing." });
  }

  async function setupCalendar() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/stores/booking-calendar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: j.error ?? "Couldn't set up the calendar" });
    setC({ ...c!, googleCalendarId: j.calendarId });
    setMsg({ ok: true, text: `${j.created ? "Calendar created" : "Calendar checked"}. Shared with ${j.shared?.length ?? 0} ${j.shared?.length === 1 ? "person" : "people"}.` });
  }

  return (
    <div className="flex flex-col gap-3 border-t border-edge pt-3">
      <SectionLabel>Email and calendar</SectionLabel>
      <label className="flex items-start gap-3 text-sm font-semibold">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
        <span className="flex flex-col gap-0.5">Booking page is on
          <span className="text-xs font-normal text-muted">Customers can book a free measure. Turning it on also creates the booking calendar if the store has none, shared view-only with the email below.</span>
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">Send new-booking emails to
        <input className={field} inputMode="email" value={f.notifyEmail} onChange={(e) => setF({ ...f, notifyEmail: e.target.value })} placeholder="shop@example.com" />
        <span className="text-xs font-normal text-muted">Also the reply-to on what customers receive. Empty means the shop gets no email.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">Emails come from
        <input className={field} value={f.mailFrom} onChange={(e) => setF({ ...f, mailFrom: e.target.value })} placeholder="Shop Name <bookings@yourdomain.com>" />
        <span className="text-xs font-normal text-muted">The domain must be verified in Resend. Empty uses the app&apos;s default sender with this store&apos;s name.</span>
      </label>
      <p className="text-[13px] text-muted">
        Booking calendar: {c.googleCalendarId ? <span className="font-semibold text-ink">set up ({c.googleCalendarId.length > 28 ? `${c.googleCalendarId.slice(0, 12)}…${c.googleCalendarId.slice(-14)}` : c.googleCalendarId})</span> : <span className="font-semibold text-ink">not set up yet</span>}
      </p>
      <label className="flex flex-col gap-1 text-sm font-semibold">Who can see the calendar
        <textarea className={area} rows={3} value={f.shares} onChange={(e) => setF({ ...f, shares: e.target.value })} placeholder={"felix@lealglassco.com, writer\noffice@lealglassco.com, reader"} />
        <span className="text-xs font-normal text-muted">One per line. Writer can move or cancel visits; reader can only view.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">Shop calendars that block booking times
        <textarea className={area} rows={2} value={f.busy} onChange={(e) => setF({ ...f, busy: e.target.value })} placeholder="jobs@lealglassco.com" />
        <span className="text-xs font-normal text-muted">One per line. Each must be shared with our Google account (free/busy is enough).</span>
      </label>
      {msg && <p className={`rounded-xl px-3 py-2.5 text-sm ${msg.ok ? "bg-brand-soft text-brand-dark" : "bg-bad-soft text-bad"}`}>{msg.text}</p>}
      <button onClick={save} disabled={busy} className={btnPrimary}>{busy ? "Working…" : "Save email and calendar"}</button>
      <button onClick={setupCalendar} disabled={busy} className={btnSecondary}>{c.googleCalendarId ? "Apply sharing to the calendar" : "Create the booking calendar"}</button>
    </div>
  );
}
