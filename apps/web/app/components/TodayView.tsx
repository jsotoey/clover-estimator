"use client";
import { useEffect, useMemo, useState } from "react";
import { TopBar, BottomNav, ConnectionPill, SectionLabel, Avatar, card, money } from "./ui";
import StoreSwitcher from "./StoreSwitcher";
import { describe, type RecentItem } from "./EstimateList";
import { initials } from "@/lib/stage";
import { cloverHealth } from "@/lib/cloverHealth";
import { visitState } from "@/lib/visitState";

const TZ = "America/New_York";
interface Visit { id: string; starts_at: string; minutes: number; first_name: string; last_name: string; phone: string; street: string; city: string; zip: string; project_type: string; status: string; outcome?: string | null; estimate_status?: string | null; estimate_accepted?: boolean | null }
interface Install { id: string; estimate_id: string; date: string; status: string; crew: string | null; time: string | null; customer: string | null; address: string | null }
type Item = { key: string; at: number; day: string; time: string; who: string; what: string; where: string; kind: "visit" | "install"; href: string; phone?: string; visitId?: string; problem: boolean };

const dayKey = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const clock = (t: number) => new Date(t).toLocaleString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayLabel = (k: string, today: string) => {
  const tomorrow = dayKey(Date.parse(`${today}T12:00:00Z`) + 86400_000);
  if (k === today) return "Today";
  if (k === tomorrow) return "Tomorrow";
  return new Date(`${k}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
};
/** "9:00 AM" → minutes after midnight, for ordering installs against visits. */
const clockToMin = (s: string | null) => {
  const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(s ?? "");
  return m ? ((+m[1] % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + +m[2] : 9 * 60;
};

export default function TodayView({ businessName, admin }: { businessName: string; admin: boolean }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  // Phone assistant: shown only once a store has taken a call.
  const [callInfo, setCallInfo] = useState<{ n: number; todo: number; used: number; plan: number } | null>(null);
  useEffect(() => {
    fetch("/api/calls", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (j && (j.enabled || j.calls.length)) setCallInfo({ n: j.calls.length, todo: j.calls.filter((c: { outcome: string | null; handled: boolean }) => (c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred") && !c.handled).length, used: j.usage.used, plan: j.usage.plan });
    }).catch(() => {});
  }, []);
  const [installs, setInstalls] = useState<Install[]>([]);
  const [estimates, setEstimates] = useState<RecentItem[] | null>(null);
  const [clover, setClover] = useState<"on" | "off" | "unknown">("unknown");
  const [alert, setAlert] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const [b, e, c] = await Promise.all([
        fetch("/api/bookings", { cache: "no-store" }).catch(() => null),
        fetch("/api/estimates", { cache: "no-store" }).catch(() => null),
        fetch("/api/clover-login", { cache: "no-store" }).catch(() => null),
      ]);
      if (b?.status === 401 || e?.status === 401) return location.reload();
      if (b?.ok) { const j = await b.json(); setVisits(j.bookings); setInstalls(j.installs ?? []); }
      if (e?.ok) setEstimates((await e.json()).estimates);
      if (c?.ok) {
        const j = await c.json();
        const h = cloverHealth(j);
        setAlert(h.problem);
        setClover(h.state);
      }
    };
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  const now = Date.now();
  const today = dayKey(now);

  const items = useMemo<Item[]>(() => {
    const v: Item[] = (visits ?? []).filter((x) => x.status !== "cancelled" && Date.parse(x.starts_at) + x.minutes * 60_000 >= now).map((x) => {
      const at = Date.parse(x.starts_at);
      return {
        key: `v${x.id}`, at, day: dayKey(at), time: clock(at), who: `${x.first_name} ${x.last_name}`, what: `Free measure · ${x.project_type}`,
        where: `${x.street}, ${x.city}`, kind: "visit", href: "/visits", phone: x.phone, visitId: x.id, problem: x.status === "failed",
      };
    });
    const i: Item[] = installs.filter((x) => x.date >= today).map((x) => ({
      key: `i${x.id}`, at: Date.parse(`${x.date}T00:00:00Z`) + clockToMin(x.time) * 60_000 + 5 * 3600_000, day: x.date, time: x.time ?? "Install",
      who: x.customer ?? "Customer", what: `Install${x.crew ? ` · ${x.crew}` : ""}`, where: x.address?.split(",").slice(0, 2).join(",") ?? "",
      kind: "install", href: `/estimates?id=${x.estimate_id}`, problem: x.status === "failed",
    }));
    return [...v, ...i].sort((a, b) => a.at - b.at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visits, installs, today]);

  const rows = useMemo(() => (estimates ?? []).map((r) => ({ r, d: describe(r) })), [estimates]);
  const needs = rows.filter((x) => x.d.group === "needs");
  const waiting = rows.filter((x) => x.d.group === "waiting");
  const waitingCents = waiting.reduce((n, x) => n + (x.r.total_cents ?? 0), 0);
  // Failed visits sit under To do; Next up is only work that's really on the calendar.
  const onCal = items.filter((x) => !x.problem);
  const next = onCal[0];
  const failedVisits = (visits ?? []).filter((x) => x.status === "failed" && Date.parse(x.starts_at) >= now);
  // Visits whose time has passed with no estimate and no answer yet: ask how they went.
  const askVisits = (visits ?? []).filter((x) => { const st = visitState(x, now); return st.past && st.label === "How did it go?"; });
  const todoCount = needs.length + failedVisits.length + askVisits.length;
  const todoWhy = failedVisits.length ? `${failedVisits.length} visit${failedVisits.length > 1 ? "s" : ""} not on Clover`
    : askVisits.length ? `${askVisits.length} visit${askVisits.length > 1 ? "s" : ""} to wrap up`
    : needs.some((x) => x.d.tone === "bad") ? "Something didn't go through"
    : needs.length ? `${needs.length} estimate${needs.length > 1 ? "s" : ""} to finish or send` : "All caught up";
  // Which tile's list shows under the tiles; until you tap one, To do opens by itself when it has anything.
  const [showAll, setShowAll] = useState(false);
  const [panel, setPanel] = useState<"todo" | "waiting" | "none" | null>(null);
  const open = panel === null ? (todoCount ? "todo" : null) : panel === "none" ? null : panel;

  // This week: today and the next 6 days, each with the people booked.
  const week = Array.from({ length: 7 }, (_, i) => dayKey(Date.parse(`${today}T12:00:00Z`) + i * 86400_000));
  const allByDay = new Map<string, Item[]>();
  for (const x of items) allByDay.set(x.day, [...(allByDay.get(x.day) ?? []), x]);

  const hour = Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hour12: false }));
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const loading = visits === null || estimates === null;
  const first = (who: string) => who.replace(/\s+TEST$/i, "").replace(/^TEST\s+/i, "").split(/\s+/)[0];

  const tile = (key: "todo" | "waiting", n: number, title: string, sub: string, tone: "bad" | "info") => {
    const on = open === key;
    const icon = tone === "bad"
      ? <><path d="M12 8v5M12 17h.01" /><circle cx="12" cy="12" r="9" /></>
      : <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>;
    return (
      <button onClick={() => setPanel(on ? "none" : key)} aria-expanded={on}
        className={`${card} flex flex-col items-start gap-1.5 p-3.5 text-left transition active:scale-[.98] ${on ? (tone === "bad" ? "ring-2 ring-[#F2B8B2]" : "ring-2 ring-[#B9CBF5]") : ""}`}>
        <span aria-hidden="true" className={`flex h-[34px] w-[34px] items-center justify-center rounded-xl ${tone === "bad" ? (n ? "bg-[#FDECEA] text-[#D9453A]" : "bg-brand-soft text-brand") : "bg-[#EAF0FD] text-[#3B6FE0]"}`}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">{tone === "bad" && !n ? <path d="M5 12l5 5 9-10" /> : icon}</svg>
        </span>
        <span className="font-display text-[26px] font-bold leading-none tabular-nums">{loading ? "–" : n}</span>
        <span className="text-[13px] font-semibold">{title}</span>
        <span className="truncate text-[12px] text-muted">{sub}</span>
      </button>
    );
  };

  const estRow = ({ r, d }: (typeof rows)[number]) => (
    <a key={r.id} href={`/estimates?id=${r.id}`} className="flex items-center gap-3 px-4 py-3">
      <Avatar text={initials(r.customer)} tone={d.tone === "bad" ? "bad" : d.group === "needs" ? "warn" : "plain"} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-semibold">{r.customer ?? "Estimate"}</span>
        <span className={`truncate text-[13px] ${d.tone === "bad" ? "text-bad" : "text-muted"}`}>{d.sub}</span>
      </span>
      {r.total_cents != null && <span className="shrink-0 text-[15px] font-bold tabular-nums">{money(r.total_cents)}</span>}
    </a>
  );

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-paper">
      <TopBar title={hello} business={<StoreSwitcher name={businessName} admin={admin} />} right={<ConnectionPill state={clover} />} />
      <div className="flex flex-1 flex-col gap-3.5 px-4 pb-6 pt-1">
        {alert && (
          <a href="/clover" role="alert" className="flex items-center gap-3 rounded-[20px] bg-bad-soft px-4 py-3.5 text-bad">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
            <span className="flex-1 text-[14px] font-semibold leading-snug">{alert}</span>
            <span className="shrink-0 text-[13px] font-bold underline">Fix</span>
          </a>
        )}

        {callInfo && callInfo.todo > 0 && (
          <a href="/calls" className={`flex items-center gap-3 rounded-[20px] px-4 py-3 ${callInfo.todo ? "bg-warn-soft text-warn shadow-[0_1px_3px_rgba(154,74,8,.15)]" : "bg-white text-ink shadow-[0_1px_3px_rgba(20,24,27,.08)]"}`}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg>
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{callInfo.todo ? `${callInfo.todo} call${callInfo.todo > 1 ? "s" : ""} to return` : "Calls: nobody waiting"}</span>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M9 6l6 6-6 6" /></svg>
          </a>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          {/* Next up: green = what's next */}
          {next ? (
            <div className="col-span-2 flex flex-col gap-2.5 rounded-[26px] bg-gradient-to-br from-[#DDF5EA] to-[#EAF0FD] p-4 text-ink shadow-[0_1px_2px_rgba(20,24,27,.05),0_8px_24px_rgba(14,138,95,.12)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold uppercase tracking-[0.06em] text-brand-dark">Next up · {dayLabel(next.day, today)} {next.time}</span>
                <span className="rounded-full bg-white/80 px-2.5 py-1 text-[12px] font-bold text-brand-dark">{next.kind === "install" ? "Install" : "Visit"}</span>
              </div>
              <p className="font-display text-[24px] font-bold leading-tight">{next.who.replace(/\s+TEST$/i, "")}</p>
              <p className="-mt-1 text-[14px] text-muted">{[next.what.replace(/^Free measure · /, ""), next.where].filter(Boolean).join(" · ")}</p>
              <div className="mt-0.5 grid grid-cols-3 gap-2">
                <a href={`https://maps.google.com/?q=${encodeURIComponent(next.where)}`} target="_blank" rel="noreferrer"
                  className="flex h-11 items-center justify-center rounded-xl bg-white/80 text-[14px] font-semibold text-ink">Map</a>
                {next.phone
                  ? <a href={`tel:${next.phone.replace(/\D/g, "")}`} className="flex h-11 items-center justify-center rounded-xl bg-white/80 text-[14px] font-semibold text-ink">Call</a>
                  : <a href={next.href} className="flex h-11 items-center justify-center rounded-xl bg-white/80 text-[14px] font-semibold text-ink">Details</a>}
                {next.visitId
                  ? <a href={`/new?visit=${next.visitId}`} className="flex h-11 items-center justify-center rounded-xl bg-brand text-[14px] font-bold text-white">Estimate</a>
                  : <a href={next.href} className="flex h-11 items-center justify-center rounded-xl bg-brand text-[14px] font-bold text-white">Open</a>}
              </div>
            </div>
          ) : (
            <div className={`${card} col-span-2 p-5 text-[15px] text-muted`}>{loading ? "Loading…" : "Nothing on the calendar yet."}</div>
          )}
          {tile("todo", todoCount, "To do", todoWhy, "bad")}
          {tile("waiting", waiting.length, "Waiting", waitingCents ? `${money(waitingCents)} out` : "On customers", "info")}
        </div>

        {open === "todo" && todoCount > 0 && (() => {
          const nodes = [
            ...failedVisits.map((v) => (
              <a key={v.id} href={`/visits?day=${dayKey(Date.parse(v.starts_at))}`} className="flex items-center gap-3 px-4 py-3">
                <Avatar text={initials(`${v.first_name} ${v.last_name}`)} tone="bad" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-semibold">{v.first_name} {v.last_name}</span>
                  <span className="truncate text-[13px] text-bad">Not on the Clover calendar · tap to fix</span>
                </span>
              </a>
            )),
            ...needs.map(estRow),
            ...askVisits.map((v) => (
              <a key={`a${v.id}`} href={`/visits?day=${dayKey(Date.parse(v.starts_at))}`} className="flex items-center gap-3 px-4 py-3">
                <Avatar text={initials(`${v.first_name} ${v.last_name}`)} tone="warn" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-semibold">{v.first_name} {v.last_name}</span>
                  <span className="truncate text-[13px] text-warn">Visit was {new Date(v.starts_at).toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" })} · how did it go?</span>
                </span>
              </a>
            )),
          ];
          return (
            <div className={`${card} divide-y divide-line/70 overflow-hidden`}>
              {(showAll ? nodes : nodes.slice(0, 3))}
              {nodes.length > 3 && (
                <button onClick={() => setShowAll(!showAll)} className="flex h-12 w-full items-center justify-center text-[14px] font-semibold text-brand">
                  {showAll ? "Show less" : `See all ${nodes.length}`}
                </button>
              )}
            </div>
          );
        })()}
        {open === "waiting" && (
          waiting.length
            ? <div className={`${card} divide-y divide-line/70 overflow-hidden`}>{waiting.slice(0, 8).map(estRow)}</div>
            : <p className={`${card} p-4 text-[15px] text-muted`}>Nothing waiting on customers.</p>
        )}

        <div className="flex items-baseline justify-between pt-1">
          <SectionLabel>This week</SectionLabel>
          <a href="/visits" className="text-[13px] font-semibold text-brand">Calendar</a>
        </div>
        <div className={`${card} grid grid-cols-7 gap-1 p-2.5`}>
          {week.map((k, i) => {
            const list = allByDay.get(k) ?? [];
            const d = new Date(`${k}T12:00:00Z`);
            return (
              <a key={k} href={`/visits?day=${k}`} aria-label={`${d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })}: ${list.length ? list.map((x) => x.who).join(", ") : "nothing booked"}`}
                className={`flex min-h-[92px] min-w-0 flex-col items-stretch gap-1 rounded-xl p-1 ${i === 0 ? "bg-brand-soft" : ""}`}>
                <span className={`text-center text-[11px] font-semibold ${i === 0 ? "text-brand" : "text-muted"}`}>{d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" })}</span>
                <span className="text-center font-display text-[16px] font-bold">{d.getUTCDate()}</span>
                {list.slice(0, 2).map((x) => (
                  <span key={x.key} className={`truncate rounded-[6px] px-1 py-[3px] text-[9px] font-bold leading-tight text-white ${x.problem ? "bg-[#D9453A]" : x.kind === "install" ? "bg-[#3B6FE0]" : "bg-brand"}`}>
                    {x.kind === "install" ? "Install" : first(x.who)}
                  </span>
                ))}
                {list.length > 2 && <span className="text-center text-[10px] font-semibold text-muted">+{list.length - 2}</span>}
              </a>
            );
          })}
        </div>
      </div>
      <BottomNav active="today" store={businessName} />
    </main>
  );
}
