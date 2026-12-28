"use client";
import { visitState } from "@/lib/visitState";
import { useEffect, useMemo, useState } from "react";
import MessageSettings from "./MessageSettings";
import { TopBar, BottomNav, SectionLabel, Tag, card, btnSecondary, btnPrimary, type Tone } from "./ui";

export interface Visit {
  id: string; starts_at: string; minutes: number; first_name: string; last_name: string; email: string; phone: string;
  street: string; unit: string | null; city: string; zip: string; project_type: string; details: string;
  status: string; error: string | null; photos: string[];
  outcome?: string | null; estimate_status?: string | null; estimate_accepted?: boolean | null; estimate_id?: string | null;
}
interface Install { id: string; estimate_id: string; date: string; status: string; crew: string | null; time: string | null; customer: string | null; address: string | null }
interface DaySlots { date: string; slots: { start: string; label: string }[] }
type View = "calendar" | "list";

export const TZ = "America/New_York";
const STATUS: Record<string, [Tone, string]> = {
  to_book: ["warn", "Waiting to add to Clover"], booking: ["warn", "Adding to Clover"], booked: ["good", "On Clover calendar"],
  test_run: ["warn", "Not added (test)"], failed: ["bad", "Not in Clover"], cancelled: ["plain", "Cancelled"],
};
const INSTALL: Record<string, [string, string]> = {
  awaiting_customer: ["Customer picking a date", "bg-warn-soft text-warn"], tentative: ["Penciled in", "bg-[#EAF0FD] text-[#3B6FE0]"], to_confirm: ["Planned", "bg-[#EAF0FD] text-[#3B6FE0]"],
  confirmed: ["Confirmed", "bg-[#EAF0FD] text-[#3B6FE0]"], done: ["Done", "bg-[#EEF0F3] text-muted"],
  failed: ["Not in Clover", "bg-bad-soft text-bad"], to_reschedule: ["Moving", "bg-warn-soft text-warn"],
};
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, ...o });
const when = (iso: string) => fmt(iso, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const clock = (iso: string) => fmt(iso, { hour: "numeric", minute: "2-digit" });
/** YYYY-MM-DD in the shop's time zone. */
const dayKey = (iso: string | number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
// Plain calendar-date math on YYYY-MM-DD (noon UTC avoids any DST edge).
const toD = (k: string) => new Date(`${k}T12:00:00Z`);
const addDays = (k: string, n: number) => { const d = toD(k); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekStart = (k: string) => addDays(k, -toD(k).getUTCDay()); // Sunday
const label = (k: string, o: Intl.DateTimeFormatOptions) => toD(k).toLocaleDateString("en-US", { timeZone: "UTC", ...o });

/** Visits customers booked on the store's booking page: a list, or a day / week / month calendar. */
export default function VisitsList({ businessName }: { businessName: string }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [installs, setInstalls] = useState<Install[]>([]);
  const [url, setUrl] = useState<string | null>(null);
  const [calendar, setCalendar] = useState<"google" | "clover">("clover");
  const [signature, setSignature] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [view, setView] = useState<View>("calendar");
  const [focus, setFocus] = useState(() => dayKey(Date.now()));
  // Links from Today (?day=YYYY-MM-DD) open the calendar on that day.
  useEffect(() => {
    const d = new URLSearchParams(location.search).get("day");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setFocus(d);
  }, []);
  const [showMsg, setShowMsg] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);

  async function load() {
    const r = await fetch("/api/bookings", { cache: "no-store" });
    if (!r.ok) { setMsg("Couldn't load visits. Pull to refresh."); return; }
    const j = await r.json();
    setVisits(j.bookings);
    setInstalls(j.installs ?? []);
    setUrl(j.bookingUrl);
    setCalendar(j.calendar === "google" ? "google" : "clover");
    setSignature(j.signature ?? null);
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, []);

  async function setOutcome(id: string, outcome: "done" | "no_show" | null) {
    const r = await fetch(`/api/bookings/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "outcome", outcome }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? (outcome === "done" ? "Marked as visited." : outcome === "no_show" ? "Marked as a no-show." : "Cleared.") : j.error ?? "That didn't work.");
    load();
  }

  async function act(id: string, action: "retry" | "cancel") {
    if (action === "cancel" && !confirm(calendar === "google" ? "Cancel this visit? It comes off your calendar, the time reopens on your booking page, and the customer is emailed." : "Cancel this visit? This frees the time on your booking page. If it's on the Clover calendar, remove it there too.")) return;
    const r = await fetch(`/api/bookings/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? (action === "retry" ? "Trying again…" : `Visit cancelled.${j.emailed ? " The customer was emailed." : ""}${j.calendarNote ? ` ${j.calendarNote}` : ""}`) : j.error ?? "That didn't work.");
    load();
  }

  const active = useMemo(() => (visits ?? []).filter((v) => v.status !== "cancelled"), [visits]);
  const byDay = useMemo(() => {
    const m = new Map<string, Visit[]>();
    for (const v of active) { const k = dayKey(v.starts_at); m.set(k, [...(m.get(k) ?? []), v]); }
    for (const l of m.values()) l.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    return m;
  }, [active]);

  const installsByDay = useMemo(() => {
    const m = new Map<string, Install[]>();
    for (const i of installs) m.set(i.date, [...(m.get(i.date) ?? []), i]);
    return m;
  }, [installs]);

  const now = Date.now();
  const upcoming = visits?.filter((v) => Date.parse(v.starts_at) >= now - 3600_000) ?? [];
  const past = visits?.filter((v) => Date.parse(v.starts_at) < now - 3600_000) ?? [];
  const today = dayKey(now);

  const details = (v: Visit) => {
    const addr = `${v.street}${v.unit ? `, ${v.unit}` : ""}, ${v.city} ${v.zip}`;
    return (
      <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 text-sm">
        <p className="whitespace-pre-wrap">{v.details}</p>
        {v.photos.length > 0 && (
          <div className="flex gap-2">
            {v.photos.map((p) => (
              <a key={p} href={p} target="_blank" rel="noreferrer" className="h-20 w-20 overflow-hidden rounded-xl border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p} alt="Customer photo" className="h-full w-full object-cover" />
              </a>
            ))}
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          <a className={btnSecondary} href={`tel:${v.phone.replace(/\D/g, "")}`}>Call</a>
          <a className={btnSecondary} href={`sms:${v.phone.replace(/\D/g, "")}`}>Text</a>
          <a className={btnSecondary} href={`https://maps.google.com/?q=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer">Map</a>
        </div>
        <p className="text-muted">{v.phone} · {v.email}</p>
        {v.error && <p className="rounded-xl bg-bad-soft p-2.5 text-bad">{v.error}</p>}
        {moving === v.id ? (
          <Reschedule visit={v} store={businessName} signature={signature} onDone={(m) => { setMoving(null); if (m) setMsg(m); load(); }} />
        ) : (
          (() => {
            const st = visitState(v, Date.now(), calendar);
            return (
              <div className="grid grid-cols-2 gap-2">
                {(v.status === "failed" || v.status === "test_run") && !st.past && <button className={`${btnSecondary} col-span-2`} onClick={() => act(v.id, "retry")}>Try again</button>}
                {v.estimate_id
                  ? <a className={`${btnPrimary} col-span-2 text-center`} href={`/estimates?id=${v.estimate_id}`}>Open the estimate</a>
                  : v.status !== "cancelled" && <a className={`${btnPrimary} col-span-2 text-center`} href={`/new?visit=${v.id}`}>Start estimate</a>}
                {st.past && !v.estimate_id && v.status !== "cancelled" && (v.outcome ? (
                  <button className={`${btnSecondary} col-span-2`} onClick={() => setOutcome(v.id, null)}>Undo “{st.label}”</button>
                ) : <>
                  <button className={btnSecondary} onClick={() => setOutcome(v.id, "done")}>Visited, no estimate</button>
                  <button className={btnSecondary} onClick={() => setOutcome(v.id, "no_show")}>No-show</button>
                </>)}
                {v.status !== "cancelled" && v.status !== "booking" && <>
                  <button className={btnSecondary} onClick={() => setMoving(v.id)}>Reschedule</button>
                  {!st.past && <button className={btnSecondary} onClick={() => act(v.id, "cancel")}>Cancel visit</button>}
                </>}
              </div>
            );
          })()
        )}
      </div>
    );
  };

  const row = (v: Visit, timeOnly = false) => {
    const st = visitState(v, Date.now(), calendar);
    const tone: Tone = st.tone === "info" ? "plain" : st.tone;
    const tag = st.label;
    const isOpen = open === v.id;
    return (
      <li key={v.id} className={`${card} relative overflow-hidden p-4 pl-5 ${v.status === "cancelled" ? "opacity-60" : ""}`}>
        <span aria-hidden="true" className={`absolute inset-y-3 left-0 w-1 rounded-r-full ${tone === "bad" ? "bg-bad" : tone === "warn" ? "bg-[#D98A2B]" : st.tone === "info" ? "bg-[#3B6FE0]" : st.past || tone === "plain" ? "bg-[#C9C5BA]" : "bg-brand"}`} />
        <a className="flex w-full items-start justify-between gap-3 text-left" href={`/visits/${v.id}`}>
          <div className="min-w-0">
            <p className="font-display text-lg font-bold leading-tight">{timeOnly ? `${clock(v.starts_at)} – ${clock(new Date(Date.parse(v.starts_at) + v.minutes * 60_000).toISOString())}` : when(v.starts_at)}</p>
            <p className="truncate font-semibold">{v.first_name} {v.last_name} · {v.project_type}</p>
            <p className="truncate text-sm text-muted">{v.street}, {v.city}</p>
          </div>
          {st.tone === "info" ? <span className="inline-flex shrink-0 items-center rounded-full bg-[#EAF0FD] px-2 py-[3px] text-[11px] font-bold text-[#3B6FE0]">{tag}</span> : <Tag tone={tone}>{tag}</Tag>}
        </a>
      </li>
    );
  };

  const installRow = (i: Install) => (
    <li key={i.id}>
      <a href={`/estimates?id=${i.estimate_id}`} className={`${card} relative flex items-start justify-between gap-3 overflow-hidden p-4 pl-5`}>
        <span aria-hidden="true" className={`absolute inset-y-3 left-0 w-1 rounded-r-full ${i.status === "failed" ? "bg-bad" : "bg-[#3B6FE0]"}`} />
        <div className="min-w-0">
          <p className="font-display text-lg font-bold leading-tight">{i.time ?? "Install"}</p>
          <p className="truncate font-semibold">{i.customer ?? "Customer"} · Install</p>
          <p className="truncate text-sm text-muted">{[i.crew, i.address?.split(",")[0]].filter(Boolean).join(" · ")}</p>
        </div>
        <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-[3px] text-[11px] font-bold ${INSTALL[i.status]?.[1] ?? "bg-warn-soft text-warn"}`}>
          {INSTALL[i.status]?.[0] ?? "Adding to Clover"}
        </span>
      </a>
    </li>
  );

  // Arrows move a month; the selected day keeps its day number where it can.
  const step = (n: number) => setFocus((f) => {
    const d = toD(f); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return d.toISOString().slice(0, 10);
  });
  const title = label(focus, { month: "long", year: "numeric" });

  const dayList = (k: string, compact = false) => {
    const list = byDay.get(k) ?? [];
    const ins = installsByDay.get(k) ?? [];
    const words = [list.length && `${list.length} visit${list.length > 1 ? "s" : ""}`, ins.length && `${ins.length} install${ins.length > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
    return (
      <section key={k} className="flex flex-col gap-2">
        <div className={`flex items-baseline justify-between ${k === today ? "text-brand" : ""}`}>
          <span className="font-semibold">{label(k, { weekday: "long", month: "short", day: "numeric" })}{k === today ? " · Today" : ""}</span>
          <span className="text-sm text-muted">{words}</span>
        </div>
        {(list.length > 0 || ins.length > 0) && <ul className="flex flex-col gap-2">{ins.map(installRow)}{list.map((v) => row(v, true))}</ul>}
        {!compact && !list.length && !ins.length && <p className="rounded-2xl border-[1.5px] border-dashed border-edge p-4 text-sm text-muted">Nothing booked. Open all day.</p>}
      </section>
    );
  };

  /** Compact month: each day shows who's booked (green visit, blue install, red not on Clover, gray done). */
  const month = () => {
    const first = (() => { const d = toD(focus); d.setUTCDate(1); return d.toISOString().slice(0, 10); })();
    const start = weekStart(first);
    const m = first.slice(0, 7);
    const lastCell = addDays(weekStart(addDays(first, new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate() - 1)), 6);
    const cells: string[] = [];
    for (let k = start; k <= lastCell; k = addDays(k, 1)) cells.push(k);
    const chip = (key: string, text: string, cls: string) => (
      <span key={key} className={`mt-[2px] block truncate rounded-[5px] px-1 py-[2px] text-left text-[9px] font-bold leading-tight ${cls}`}>{text}</span>
    );
    const firstName = (v: Visit) => v.first_name.replace(/^TEST$/i, v.last_name) || v.last_name;
    return (
      <div className={`${card} p-2`}>
        <div className="grid grid-cols-7 pb-1 pt-0.5 text-center text-[10px] font-bold uppercase tracking-[0.06em] text-muted">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i}>{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-0.5">
          {cells.map((k) => {
            const dv = byDay.get(k) ?? [];
            const di = installsByDay.get(k) ?? [];
            const inMonth = k.slice(0, 7) === m;
            const sel = k === focus;
            const chips = [
              ...di.map((i) => ({ key: `i${i.id}`, text: "Install", cls: i.status === "failed" ? "bg-[#D9453A] text-white" : "bg-[#3B6FE0] text-white" })),
              ...dv.map((v) => {
                const t = visitState(v, Date.now(), calendar).tone;
                const cls = t === "bad" ? "bg-[#D9453A] text-white" : t === "plain" ? "bg-[#E9ECF0] text-muted" : t === "warn" ? "bg-[#FCE9C2] text-[#8A5A00]" : t === "info" ? "bg-[#3B6FE0] text-white" : "bg-brand text-white";
                return { key: v.id, text: firstName(v), cls };
              }),
            ];
            return (
              <button key={k} onClick={() => { setFocus(k); setOpen(null); }} aria-pressed={sel}
                aria-label={`${label(k, { weekday: "long", month: "long", day: "numeric" })}${dv.length ? `: ${dv.map((v) => `${v.first_name} ${v.last_name}`).join(", ")}` : ""}${di.length ? `, ${di.length} install${di.length > 1 ? "s" : ""}` : ""}`}
                className={`flex min-h-[58px] min-w-0 flex-col rounded-[10px] p-[3px] transition ${sel ? "bg-brand text-white" : k === today ? "bg-brand-soft" : ""}`}>
                <span className={`px-[3px] text-left text-[12px] ${sel ? "font-bold text-white" : !inMonth ? "font-semibold text-[#B6BCC5]" : k === today ? "font-bold text-brand" : "font-semibold"}`}>{Number(k.slice(8))}</span>
                {chips.slice(0, 2).map((c) => chip(c.key, c.text, c.cls))}
                {chips.length > 2 && <span className={`px-[3px] text-left text-[9px] font-bold ${sel ? "text-white/70" : "text-muted"}`}>+{chips.length - 2} more</span>}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-1.5 pb-0.5 pt-2 text-[11px] font-semibold text-muted">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-brand" />Visit</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-[#3B6FE0]" />Install</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-[#D9453A]" />{calendar === "google" ? "Not on calendar" : "Not on Clover"}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-[#DDE1E7]" />Done</span>
        </div>
      </div>
    );
  };

  // Under the selected day: the next few visits after it, so the week ahead is visible without tapping around.
  const upcomingAfter = (k: string) => {
    const next = active.filter((v) => dayKey(v.starts_at) > k).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, 5);
    return next.length ? <><SectionLabel>Coming up after</SectionLabel><ul className="flex flex-col gap-2">{next.map((v) => row(v))}</ul></> : null;
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-paper">
      <TopBar title={view === "calendar" ? label(focus, { month: "long" }) : "Calendar"} business={businessName}
        right={<span className="flex shrink-0 gap-1.5">
          <button onClick={() => { setFocus(today); setOpen(null); setView("calendar"); }} className="rounded-xl bg-white px-2.5 py-2 text-[12px] font-bold shadow-[0_1px_2px_rgba(20,24,27,.08)]">Today</button>
          <button onClick={() => setShowMsg(!showMsg)} aria-label="Customer message settings" aria-pressed={showMsg} className={`flex h-9 w-9 items-center justify-center rounded-xl shadow-[0_1px_2px_rgba(20,24,27,.08)] ${showMsg ? "bg-brand-soft text-brand" : "bg-white text-muted"}`}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
          </button>
        </span>} />
      <main className="flex flex-1 flex-col gap-3 px-3 pb-6 pt-1">
        <div className="flex items-center gap-2">
          {view === "calendar" && <>
            <button onClick={() => step(-1)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-[0_1px_2px_rgba(20,24,27,.08)]" aria-label="Previous month">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg></button>
            <span className="min-w-[44px] text-center text-[13px] font-semibold text-muted">{title.split(" ")[1]}</span>
            <button onClick={() => step(1)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-[0_1px_2px_rgba(20,24,27,.08)]" aria-label="Next month">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg></button>
          </>}
          <div className="ml-auto grid grid-cols-2 gap-1 rounded-xl bg-[#EEF0F3] p-1 text-[12px] font-semibold" role="tablist">
            {(["calendar", "list"] as View[]).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={`h-7 rounded-lg px-3 transition ${view === v ? "bg-white shadow-[0_1px_3px_rgba(20,24,27,.12)]" : "text-muted"}`}>{v === "calendar" ? "Month" : "List"}</button>
            ))}
          </div>
        </div>
        {!url && visits && <p className="text-sm text-muted">Online booking is off for this store.</p>}
        {showMsg && <MessageSettings onSaved={(sig) => setSignature(sig)} />}

        {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
        {visits && calendar === "clover" && (
          <p role="note" className="rounded-xl bg-warn-soft px-3.5 py-3 text-[13px] leading-snug text-ink">
            No Google calendar is connected for this store, so visits are not on a Google calendar. An admin can turn on Booking in Stores, Settings, which creates one.
          </p>
        )}
        {!visits && <p className="text-sm text-muted">Loading…</p>}
        {visits && view === "list" && (
          <>
            <SectionLabel>Upcoming</SectionLabel>
            {upcoming.length ? <ul className="flex flex-col gap-3">{upcoming.map((v) => row(v))}</ul> : <p className="text-sm text-muted">No visits booked yet.</p>}
            {past.length > 0 && <><SectionLabel>Past two weeks</SectionLabel><ul className="flex flex-col gap-3">{past.map((v) => row(v))}</ul></>}
          </>
        )}
        {visits && view === "calendar" && <>{month()}{url && <a href={url} target="_blank" rel="noreferrer" className="self-center text-[13px] font-semibold text-brand">Open the customer booking page ↗</a>}{dayList(focus)}{upcomingAfter(focus)}</>}
      </main>
      <BottomNav active="visits" store={businessName} />
    </div>
  );
}

/** Pick a new time: open times by the shop's rules, or any other day and time that doesn't overlap a visit. */
const NY = "America/New_York";
const whenText = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: NY, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** A full-screen sheet over the page, for "are you sure" and "all set". */
export function Sheet({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={onClose}>
      <div className="flex w-full max-w-md flex-col gap-4 rounded-[24px] bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

export function Reschedule({ visit, store, signature, onDone }: { visit: Visit; store: string; signature: string | null; onDone: (msg?: string) => void }) {
  const [days, setDays] = useState<DaySlots[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const [date, setDate] = useState(dayKey(visit.starts_at));
  const [time, setTime] = useState("09:00");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Step 2: confirm the new time. Step 3: all set, and tell the customer.
  const [pick, setPick] = useState<{ body: Record<string, string>; when: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [force, setForce] = useState(false); // emergency: allow outside visit hours or overlapping drive time
  const [noEmail, setNoEmail] = useState(false); // the shop is calling the customer instead
  const [done, setDone] = useState<{ when: string; onClover: boolean; emailed: boolean; calendarNote: string | null } | null>(null);

  useEffect(() => {
    fetch(`/api/bookings/${visit.id}`, { cache: "no-store" }).then((r) => r.json()).then((j) => {
      const d = (j.days ?? []).filter((x: DaySlots) => x.slots.length);
      setDays(d);
      setDay(d[0]?.date ?? null);
    }).catch(() => setDays([]));
  }, [visit.id]);

  async function save() {
    if (!pick) return;
    setBusy(true); setErr("");
    const r = await fetch(`/api/bookings/${visit.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reschedule", ...pick.body, force, notify: !noEmail }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? "That didn't work."); setPick(null); return; }
    setDone({ when: pick.when, onClover: !!j.onClover, emailed: !!j.emailed, calendarNote: j.calendarNote ?? null });
    setPick(null);
  }

  const slots = days?.find((d) => d.date === day)?.slots ?? [];
  const name = `${visit.first_name} ${visit.last_name}`.replace(/\s+TEST$/i, "");
  const note = done ? `Hi ${visit.first_name.replace(/^TEST\s+/i, "")}, this is ${store}. Your free measure and estimate is now ${done.when}. Reply here if that time doesn't work.${signature ? `\n\n${signature}` : " Thank you!"}` : "";
  const digits = visit.phone.replace(/\D/g, "");
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-[#F1F3F6] p-3">
      <p className="font-semibold">Move to…</p>
      {!days && <p className="text-muted">Loading open times…</p>}
      {days && !other && (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {days.map((d) => (
              <button key={d.date} onClick={() => setDay(d.date)}
                className={`shrink-0 rounded-full border px-3 py-1.5 ${day === d.date ? "border-brand bg-brand text-white" : "border-line bg-white"}`}>
                {label(d.date, { weekday: "short", month: "short", day: "numeric" })}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {slots.map((s) => (
              <button key={s.start} disabled={busy} onClick={() => { setChecked(false); setPick({ body: { start: s.start }, when: whenText(s.start) }); }}
                className="rounded-xl border border-line bg-white py-2 font-semibold">{s.label}</button>
            ))}
          </div>
          {!days.length && <p className="text-muted">No open times in the next two weeks.</p>}
        </>
      )}
      {other && (
        <div className="grid grid-cols-2 gap-2">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-xl border border-line bg-white p-2" />
          <input type="time" value={time} step={900} onChange={(e) => setTime(e.target.value)} className="rounded-xl border border-line bg-white p-2" />
          <button disabled={busy} onClick={() => { setChecked(false); setPick({ body: { date, time }, when: whenText(new Date(`${date}T${time}:00-05:00`).toISOString()) }); }}
            className={`${btnPrimary} col-span-2`}>Move to this time</button>
        </div>
      )}
      {err && <p className="text-bad">{err}</p>}
      <div className="flex justify-between text-sm">
        <button onClick={() => setOther(!other)} className="font-semibold text-brand">{other ? "Show open times" : "Pick another day or time"}</button>
        <button onClick={() => onDone()} className="text-muted">Close</button>
      </div>

      {pick && (
        <Sheet onClose={() => setPick(null)}>
          <p className="font-display text-[22px] font-bold leading-tight">Move {name}?</p>
          <div className="flex flex-col gap-2 rounded-2xl bg-[#F1F3F6] p-4 text-[15px]">
            <p className="text-muted line-through">{whenText(visit.starts_at)}</p>
            <p className="font-semibold">→ {pick.when}</p>
          </div>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#0E8A5F]" />
            <span>I&apos;ve checked this new time with the customer.</span>
          </label>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#0E8A5F]" />
            <span>Emergency: allow this even outside visit hours or on top of another visit.</span>
          </label>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" checked={noEmail} onChange={(e) => setNoEmail(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#0E8A5F]" />
            <span>Don&apos;t email them. I&apos;m calling the customer.</span>
          </label>
          <button disabled={!checked || busy} onClick={save} className={btnPrimary}>{busy ? "Moving…" : "Move visit"}</button>
          <button onClick={() => setPick(null)} className={btnSecondary}>Back</button>
        </Sheet>
      )}

      {done && (
        <Sheet onClose={() => onDone("Moved.")}>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
            </span>
            <div>
              <p className="font-display text-[22px] font-bold leading-tight">All set</p>
              <p className="text-[15px] text-muted">{name} is now {done.when}.</p>
            </div>
          </div>
          {done.emailed ? (
            <div className="flex flex-col gap-1 rounded-2xl bg-brand-soft p-4 text-[14px] text-brand-dark">
              <p className="font-semibold">The customer was emailed the new time.</p>
              <p>The email has the updated calendar entry and their link to cancel or reschedule.</p>
              {done.calendarNote && <p className="text-warn">{done.calendarNote}</p>}
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-2xl bg-warn-soft p-4 text-[14px] text-warn">
              <p className="font-semibold">The customer hasn&apos;t been told yet.</p>
              <p>We couldn&apos;t email them. Send the new time now. It opens your phone&apos;s Messages or Mail with the note written for you.</p>
              {done.onClover && <p>Also move it on the Clover calendar so Clover&apos;s reminder has the right time.</p>}
              {done.calendarNote && <p>{done.calendarNote}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <a href={`sms:${digits}?&body=${encodeURIComponent(note)}`} className={done.emailed ? btnSecondary : btnPrimary}>Also text them</a>
            <a href={`mailto:${visit.email}?subject=${encodeURIComponent(`Your visit is now ${done.when}`)}&body=${encodeURIComponent(note)}`} className={btnSecondary}>{done.emailed ? "Also email" : "Email them"}</a>
          </div>
          <button onClick={() => onDone("Moved.")} className="text-[15px] font-semibold text-muted">Done</button>
        </Sheet>
      )}
    </div>
  );
}
