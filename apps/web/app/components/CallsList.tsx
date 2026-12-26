"use client";
import { useCallback, useEffect, useState } from "react";
import { outcomeLabel } from "@ce/core";
import PushToggle from "./PushToggle";
import { TopBar, BottomNav, Tag, Avatar, card, btnPill, btnPillBrand, type Tone } from "./ui";
import { initials } from "@/lib/stage";

interface CallRow {
  id: number; started_at: string; seconds: number; from_number: string | null; caller_name: string | null; outcome: string | null; urgent: boolean;
  question: string | null; summary: string | null; transcript: string | null; handled: boolean; booking_id: string | null; caller_email?: string | null; ack_sent_at?: string | null;
  booking_starts_at: string | null; booking_project: string | null;
}
interface Sync { ok: boolean; reason?: string }
interface Usage { used: number; plan: number; pct: number; level: "ok" | "warn" | "over"; left: number }

const toneOf = (c: CallRow): Tone => (c.urgent ? "bad" : c.outcome === "booked" ? "good" : c.outcome === "message" || c.outcome === "transferred" ? "warn" : "plain");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const len = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60 ? `${s % 60}s` : ""}`.trim());

/** Retell's transcript is "Agent: ..." and "User: ..." lines; show it as a chat. */
function Transcript({ text }: { text: string }) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(Agent|User):\s*(.*)$/i.exec(l);
    return m ? { agent: m[1].toLowerCase() === "agent", text: m[2] } : { agent: true, text: l };
  });
  return (
    <div className="flex max-h-96 flex-col gap-2 overflow-auto rounded-xl bg-[#F4F2EC] p-3" aria-label="Transcript">
      {lines.map((l, i) => (
        <p key={i} className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-[13px] leading-snug ${l.agent ? "self-start bg-white" : "self-end bg-brand text-white"}`}>
          <span className="block text-[10px] font-semibold uppercase tracking-wide opacity-60">{l.agent ? "Penelope" : "Caller"}</span>{l.text}
        </p>
      ))}
    </div>
  );
}


/** Who to call first: urgent, then whoever has waited longest, then longer calls (more at stake). */
function priority(c: CallRow): { c: CallRow; score: number; why: string[] } {
  const hours = Math.max(0, (Date.now() - new Date(c.started_at).getTime()) / 3_600_000);
  const why: string[] = [];
  let score = Math.min(hours, 72);
  if (c.urgent) { score += 1000; why.push("Urgent"); }
  if (hours >= 1) why.push(hours < 24 ? `Waiting ${Math.floor(hours)}h` : `Waiting ${Math.floor(hours / 24)}d`);
  if (c.seconds >= 90) { score += 20; why.push("Long call"); }
  if (c.outcome === "transferred") { score += 30; why.push("Asked for a person"); }
  return { c, score, why };
}

const MIX: { key: string; label: string; color: string; match: (c: CallRow) => boolean }[] = [
  { key: "booked", label: "Booked", color: "bg-brand", match: (c) => c.outcome === "booked" },
  { key: "message", label: "Messages", color: "bg-warn", match: (c) => (c.outcome === "message" || c.outcome === "transferred") && !c.urgent },
  { key: "urgent", label: "Urgent", color: "bg-bad", match: (c) => c.urgent },
  { key: "info", label: "Just asking", color: "bg-[#9AA79F]", match: (c) => c.outcome === "info" && !c.urgent },
  { key: "hung", label: "Hung up", color: "bg-[#D9D6CC]", match: (c) => c.outcome === "no_answer" && !c.urgent },
];

/** The numbers at a glance: how long calls run, what they turned into, and the staff time the phone assistant covered. */
function Dashboard({ calls }: { calls: CallRow[] }) {
  const real = calls.filter((c) => c.seconds >= 8);
  const avg = real.length ? Math.round(real.reduce((a, c) => a + c.seconds, 0) / real.length) : 0;
  const booked = calls.filter((c) => c.outcome === "booked").length;
  const answered = calls.filter((c) => c.outcome === "booked" || c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred" || c.outcome === "info").length;
  const saved = Math.round(real.reduce((a, c) => a + c.seconds, 0) / 60);
  const rate = real.length ? Math.round((booked / real.length) * 100) : 0;
  const counts = MIX.map((m) => ({ ...m, n: calls.filter(m.match).length }));
  const total = Math.max(1, counts.reduce((a, m) => a + m.n, 0));
  const tile = (k: string, v: string | number, sub?: string) => (
    <div key={k} className={`${card} px-3 py-3`}><p className="font-display text-[22px] font-bold leading-none">{v}</p><p className="mt-1 text-[12px] font-medium">{k}</p>{sub && <p className="text-[11px] text-muted">{sub}</p>}</div>
  );
  return (
    <section className="flex flex-col gap-3" aria-label="Call dashboard">
      <div className="grid grid-cols-2 gap-2">
        {tile("Avg time on a call", len(avg), `${real.length} real calls`)}
        {tile("Visits booked", booked, `${rate}% of calls`)}
        {tile("Staff time covered", `~${saved} min`, "estimate: time on the line")}
        {tile("Answered", `${answered} of ${calls.length}`, "calls picked up by Penelope")}
      </div>
      <div className={`${card} p-4`}>
        <p className="mb-2 text-[13px] font-semibold">What the calls turned into</p>
        <div className="flex h-3 overflow-hidden rounded-full bg-[#EEF0F3]" role="img" aria-label="Mix of calls">
          {counts.filter((m) => m.n).map((m) => <div key={m.key} className={m.color} style={{ width: `${(m.n / total) * 100}%` }} />)}
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          {counts.map((m) => <li key={m.key} className="flex items-center gap-2"><span className={`inline-block h-2.5 w-2.5 rounded-full ${m.color}`} />{m.label} <span className="ml-auto font-semibold">{m.n}</span></li>)}
        </ul>
      </div>
    </section>
  );
}

const needsCall = (c: CallRow) => (c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred") && !c.handled;
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 60) return `${Math.max(1, m)}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / 1440)}d`;
};
const nice = (n: string | null) => { const d = (n ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : n ?? ""; };

/** What the phone assistant did: who needs a call back first, everything else a tap away. */
export default function CallsList({ businessName }: { businessName: string }) {
  const [calls, setCalls] = useState<CallRow[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [sync, setSync] = useState<Sync | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [tab, setTab] = useState<"todo" | "all" | null>(null);
  const [stats, setStats] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async (force = false) => {
    const r = await fetch(`/api/calls${force ? "?sync=1" : ""}`, { cache: "no-store" });
    if (!r.ok) { setErr("Couldn't load calls. Tap refresh."); return; }
    const j = await r.json();
    setCalls(j.calls); setUsage(j.usage); setSync(j.sync ?? null); setErr("");
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);

  async function refresh() { setBusy(true); await load(true).catch(() => {}); setBusy(false); }
  async function handled(id: number, v: boolean) {
    setCalls((cs) => cs?.map((c) => (c.id === id ? { ...c, handled: v } : c)) ?? cs);
    await fetch(`/api/calls/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handled: v }) }).catch(() => {});
  }

  const all = calls ?? [];
  const todo = all.filter(needsCall).map((c) => priority(c)).sort((a, b) => b.score - a.score);
  const view = tab ?? (todo.length ? "todo" : "all");
  const list = view === "todo" ? todo.map((p) => p.c) : all;
  const whyOf = new Map(todo.map((p) => [p.c.id, p.why]));
  const booked = all.filter((c) => c.outcome === "booked").length;
  const bar = usage ? (usage.level === "over" ? "bg-bad" : usage.level === "warn" ? "bg-warn" : "bg-brand") : "bg-brand";

  const row = (c: CallRow) => {
    const who = c.caller_name || nice(c.from_number) || "Unknown caller";
    const isOpen = open === c.id;
    const tone = toneOf(c);
    const why = whyOf.get(c.id);
    return (
      <li key={c.id} className={`${card} overflow-hidden ${c.urgent && !c.handled ? "ring-2 ring-[#F9D5D1]" : ""}`}>
        <button className="flex w-full items-center gap-3 p-3.5 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
          <Avatar text={initials(c.caller_name) || "?"} tone={tone} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-center gap-2"><span className="truncate text-[16px] font-semibold">{who}</span><Tag tone={tone}>{outcomeLabel(c.outcome, c.urgent)}</Tag></span>
            <span className="line-clamp-1 text-[14px] text-muted">{c.summary || c.question || (c.outcome === "booked" && c.booking_starts_at ? `Booked ${when(c.booking_starts_at)}` : len(c.seconds))}</span>
            {why && why.length > 0 && <span className="text-[12px] font-semibold text-warn">{why.join(" · ")}</span>}
          </span>
          <span className="shrink-0 self-start pt-1 text-[12px] font-medium text-muted">{ago(c.started_at)}</span>
        </button>
        {isOpen && (
          <div className="flex flex-col gap-3 border-t border-line/70 p-3.5">
            <div className="flex flex-wrap gap-2">
              {c.from_number && <a className={btnPillBrand} href={`tel:${c.from_number}`}>Call {nice(c.from_number)}</a>}
              {needsCall(c) && <button className={btnPill} onClick={() => handled(c.id, true)}>Done, called back</button>}
              {c.handled && (c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred") && <button className={btnPill} onClick={() => handled(c.id, false)}>Undo</button>}
              {c.booking_id && <a className={btnPill} href="/visits">See the visit</a>}
            </div>
            {c.summary && <p className="text-[15px] leading-snug">{c.summary}</p>}
            {c.question && c.question !== c.summary && <p className="text-[14px] text-muted">They asked: {c.question}</p>}
            {c.caller_email && <p className="break-all text-[14px]"><a className="underline" href={`mailto:${c.caller_email}`}>{c.caller_email}</a>{c.ack_sent_at ? " · confirmation sent" : ""}</p>}
            <p className="text-[12px] text-muted">{when(c.started_at)} · {len(c.seconds)} on the line</p>
            {c.transcript
              ? <details className="group"><summary className="cursor-pointer text-[14px] font-semibold text-brand">Read the call</summary><div className="mt-2"><Transcript text={c.transcript} /></div></details>
              : <p className="text-[13px] text-muted">No transcript yet. It appears a moment after the call ends.</p>}
          </div>
        )}
      </li>
    );
  };

  const refreshBtn = (
    <button onClick={() => void refresh()} disabled={busy} aria-label="Refresh" className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-ink shadow-[0_1px_3px_rgba(20,24,27,.1)] active:scale-95 disabled:opacity-60">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={busy ? "animate-spin" : ""}><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" /></svg>
    </button>
  );
  const seg = (k: "todo" | "all", label: string, n: number) => (
    <button key={k} onClick={() => setTab(k)} aria-pressed={view === k}
      className={`flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold transition ${view === k ? "bg-ink text-white" : "text-muted"}`}>
      {label}<span className={`rounded-full px-1.5 text-[12px] ${view === k ? "bg-white/20" : "bg-[#EEF0F3]"}`}>{n}</span>
    </button>
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-paper">
      <TopBar title="Calls" business={businessName} backHref="/" right={refreshBtn} />
      <main className="flex min-w-0 flex-1 flex-col gap-3.5 px-4 pb-6">
        <PushToggle />
        {usage && (
          <section className={`${card} overflow-hidden`} aria-label="This month">
            <button onClick={() => setStats(!stats)} aria-expanded={stats} className="flex w-full items-center gap-3 p-3.5 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{booked} booked · {usage.left} min left</span>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[#EEF0F3]" role="progressbar" aria-valuenow={Math.min(100, usage.pct)} aria-valuemin={0} aria-valuemax={100}><span className={`block h-full ${bar}`} style={{ width: `${Math.min(100, usage.pct)}%` }} /></span>
              </span>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-muted transition ${stats ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {stats && (
              <div className="flex flex-col gap-3 border-t border-line/70 p-3.5">
                <p className="text-[13px] text-muted">{usage.used} of {usage.plan} minutes used this month.{usage.level === "over" ? " You're past this month's minutes." : usage.level === "warn" ? " Over 80% used." : ""}</p>
                {all.length > 0 && <Dashboard calls={all} />}
              </div>
            )}
          </section>
        )}
        {sync && !sync.ok && <p className="text-[13px] text-muted">{sync.reason === "no-key" ? "Transcripts and minutes need the phone system key added to the app." : sync.reason === "no-agent" ? "This store isn't linked to a phone agent yet." : "Couldn't reach the phone system just now."}</p>}
        {err && <p role="status" className="text-sm text-bad">{err}</p>}
        {!calls && !err && <p className="text-sm text-muted">Loading…</p>}
        {calls && (
          <>
            <div className="flex gap-1 rounded-full bg-white p-1 shadow-[0_1px_3px_rgba(20,24,27,.08)]" role="group" aria-label="Show">
              {seg("todo", "Call back", todo.length)}{seg("all", "All calls", all.length)}
            </div>
            {list.length === 0
              ? <p className={`${card} p-5 text-center text-[15px] text-muted`}>{view === "todo" ? "Nobody is waiting on a call back. Nice." : "No calls yet. When someone calls, they show up here."}</p>
              : <ul className="flex flex-col gap-2.5">{list.map(row)}</ul>}
          </>
        )}
      </main>
      <BottomNav active="calls" store={businessName} />
    </div>
  );
}
