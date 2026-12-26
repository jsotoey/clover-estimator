"use client";
import { useCallback, useEffect, useState } from "react";
import { outcomeLabel } from "@ce/core";
import PushToggle from "./PushToggle";
import { TopBar, BottomNav, SectionLabel, Tag, card, btnSecondary, type Tone } from "./ui";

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
        <div className="flex h-3 overflow-hidden rounded-full bg-[#ECEAE3]" role="img" aria-label="Mix of calls">
          {counts.filter((m) => m.n).map((m) => <div key={m.key} className={m.color} style={{ width: `${(m.n / total) * 100}%` }} />)}
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          {counts.map((m) => <li key={m.key} className="flex items-center gap-2"><span className={`inline-block h-2.5 w-2.5 rounded-full ${m.color}`} />{m.label} <span className="ml-auto font-semibold">{m.n}</span></li>)}
        </ul>
      </div>
    </section>
  );
}

/** What the phone assistant did: who called, what they wanted, what got booked, plus this month's minutes. */
export default function CallsList({ businessName }: { businessName: string }) {
  const [calls, setCalls] = useState<CallRow[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [sync, setSync] = useState<Sync | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async (force = false) => {
    const r = await fetch(`/api/calls${force ? "?sync=1" : ""}`, { cache: "no-store" });
    if (!r.ok) { setErr("Couldn't load calls. Pull to refresh."); return; }
    const j = await r.json();
    setCalls(j.calls); setUsage(j.usage); setSync(j.sync ?? null); setErr("");
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);

  async function refresh() { setBusy(true); await load(true).catch(() => {}); setBusy(false); }

  async function handled(id: number, v: boolean) {
    setCalls((cs) => cs?.map((c) => (c.id === id ? { ...c, handled: v } : c)) ?? cs);
    await fetch(`/api/calls/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handled: v }) }).catch(() => {});
  }

  const todo = (calls ?? []).filter((c) => (c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred") && !c.handled);
  const rest = (calls ?? []).filter((c) => !todo.includes(c));
  const top = todo.map((c) => priority(c)).sort((a, b) => b.score - a.score).slice(0, 3);
  const bar = usage ? (usage.level === "over" ? "bg-bad" : usage.level === "warn" ? "bg-warn" : "bg-brand") : "bg-brand";

  const row = (c: CallRow, why?: string[]) => {
    const who = c.caller_name || c.from_number || "Unknown caller";
    const isOpen = open === c.id;
    const needs = todo.includes(c);
    return (
      <li key={c.id} className={`${card} overflow-hidden`}>
        <button className="flex w-full items-start justify-between gap-3 p-4 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{who}</span>
            <span className="block text-[13px] text-muted">{when(c.started_at)} · {len(c.seconds)}</span>
            {(c.summary || c.question) && <span className="mt-1 line-clamp-2 block text-[14px]">{c.summary || c.question}</span>}
            {why && why.length > 0 && <span className="mt-1.5 flex flex-wrap gap-1.5">{why.map((w) => <span key={w} className="rounded-full bg-[#FBEFD9] px-2 py-0.5 text-[11px] font-semibold text-warn">{w}</span>)}</span>}
            {c.outcome === "booked" && c.booking_starts_at && <span className="mt-1 block text-[13px] text-muted">Booked {when(c.booking_starts_at)}{c.booking_project ? ` · ${c.booking_project}` : ""}</span>}
          </span>
          <Tag tone={toneOf(c)}>{outcomeLabel(c.outcome, c.urgent)}</Tag>
        </button>
        {isOpen && (
          <div className="flex flex-col gap-3 border-t border-line/70 px-4 pb-4 pt-3">
            {c.from_number && <a className="text-[14px] font-semibold text-brand" href={`tel:${c.from_number}`}>Call {c.from_number}</a>}
            {c.caller_email && <p className="text-[14px]"><span className="font-semibold">Email: </span><a className="underline" href={`mailto:${c.caller_email}`}>{c.caller_email}</a>{c.ack_sent_at ? " (we emailed them a confirmation)" : ""}</p>}
            {c.summary && <p className="rounded-xl bg-[#F4F2EC] p-3 text-[14px] leading-snug"><span className="font-semibold">Summary: </span>{c.summary}</p>}
            {c.question && c.question !== c.summary && <p className="text-[14px]"><span className="font-semibold">They asked: </span>{c.question}</p>}
            <p className="text-[12px] text-muted">{when(c.started_at)} · {len(c.seconds)} on the line</p>
            {c.transcript ? <Transcript text={c.transcript} /> : <p className="text-[13px] text-muted">No transcript yet. It appears a moment after the call ends.</p>}
            {c.booking_id && <a className={btnSecondary} href="/visits">See it on the calendar</a>}
            {(c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred") && (
              <button className={btnSecondary} onClick={() => handled(c.id, !c.handled)}>{c.handled ? "Mark as not called back" : "Called back"}</button>
            )}
          </div>
        )}
        {needs && !isOpen && <div className="px-4 pb-3 text-[12px] font-semibold text-warn">Needs a call back</div>}
      </li>
    );
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-paper">
      <TopBar title="Calls" business={businessName} backHref="/" />
      <main className="flex flex-1 flex-col gap-4 px-5 pb-6">
        <PushToggle />
        {usage && (
          <section className={`${card} p-4`} aria-label="Minutes this month">
            <div className="flex items-baseline justify-between">
              <p className="font-display text-[22px] font-bold">{usage.used} <span className="text-[15px] font-medium text-muted">of {usage.plan} min this month</span></p>
              <span className="text-[13px] text-muted">{usage.left} left</span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#ECEAE3]" role="progressbar" aria-valuenow={Math.min(100, usage.pct)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full ${bar}`} style={{ width: `${Math.min(100, usage.pct)}%` }} />
            </div>
            {usage.level !== "ok" && <p className="mt-2 text-[13px] text-warn">{usage.level === "over" ? "You're past this month's minutes." : "You've used over 80% of this month's minutes."}</p>}
          </section>
        )}
        {calls && calls.length > 0 && <Dashboard calls={calls} />}
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] text-muted">{sync && !sync.ok ? (sync.reason === "no-key" ? "Transcripts and minutes need the phone system key added to the app." : sync.reason === "no-agent" ? "This store isn't linked to a phone agent yet." : "Couldn't reach the phone system just now.") : "Updates by itself every few seconds."}</p>
          <button className={btnSecondary} onClick={() => void refresh()} disabled={busy}>{busy ? "Checking…" : "Refresh"}</button>
        </div>
        {err && <p role="status" className="text-sm text-bad">{err}</p>}
        {!calls && !err && <p className="text-sm text-muted">Loading…</p>}
        {calls && calls.length === 0 && <p className="text-sm text-muted">No calls yet. When someone calls, they show up here with what they wanted.</p>}
        {top.length > 0 && <><SectionLabel>Do these first</SectionLabel><ul className="flex flex-col gap-3">{top.map((p) => row(p.c, p.why))}</ul></>}
        {todo.filter((c) => !top.some((p) => p.c.id === c.id)).length > 0 && <><SectionLabel>Also needs a call back</SectionLabel><ul className="flex flex-col gap-3">{todo.filter((c) => !top.some((p) => p.c.id === c.id)).map((c) => row(c))}</ul></>}
        {rest.length > 0 && <><SectionLabel>All calls</SectionLabel><ul className="flex flex-col gap-3">{rest.map((c) => row(c))}</ul></>}
      </main>
      <BottomNav active="today" store={businessName} />
    </div>
  );
}
