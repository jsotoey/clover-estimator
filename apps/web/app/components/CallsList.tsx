"use client";
import { useCallback, useEffect, useState } from "react";
import { outcomeLabel } from "@ce/core";
import { TopBar, BottomNav, SectionLabel, Tag, card, btnSecondary, type Tone } from "./ui";

interface CallRow {
  id: number; started_at: string; seconds: number; from_number: string | null; caller_name: string | null; outcome: string | null; urgent: boolean;
  question: string | null; summary: string | null; transcript: string | null; handled: boolean; booking_id: string | null; caller_email?: string | null; ack_sent_at?: string | null;
  booking_starts_at: string | null; booking_project: string | null;
}
interface Usage { used: number; plan: number; pct: number; level: "ok" | "warn" | "over"; left: number }

const toneOf = (c: CallRow): Tone => (c.urgent ? "bad" : c.outcome === "booked" ? "good" : c.outcome === "message" || c.outcome === "transferred" ? "warn" : "plain");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const len = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60 ? `${s % 60}s` : ""}`.trim());

/** What the phone assistant did: who called, what they wanted, what got booked, plus this month's minutes. */
export default function CallsList({ businessName }: { businessName: string }) {
  const [calls, setCalls] = useState<CallRow[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/calls", { cache: "no-store" });
    if (!r.ok) { setErr("Couldn't load calls. Pull to refresh."); return; }
    const j = await r.json();
    setCalls(j.calls); setUsage(j.usage); setErr("");
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);

  async function handled(id: number, v: boolean) {
    setCalls((cs) => cs?.map((c) => (c.id === id ? { ...c, handled: v } : c)) ?? cs);
    await fetch(`/api/calls/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handled: v }) }).catch(() => {});
  }

  const todo = (calls ?? []).filter((c) => (c.outcome === "message" || c.outcome === "urgent" || c.outcome === "transferred") && !c.handled);
  const rest = (calls ?? []).filter((c) => !todo.includes(c));
  const bar = usage ? (usage.level === "over" ? "bg-bad" : usage.level === "warn" ? "bg-warn" : "bg-brand") : "bg-brand";

  const row = (c: CallRow) => {
    const who = c.caller_name || c.from_number || "Unknown caller";
    const isOpen = open === c.id;
    const needs = todo.includes(c);
    return (
      <li key={c.id} className={`${card} overflow-hidden`}>
        <button className="flex w-full items-start justify-between gap-3 p-4 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{who}</span>
            <span className="block text-[13px] text-muted">{when(c.started_at)} · {len(c.seconds)}</span>
            {(c.question || c.summary) && <span className="mt-1 line-clamp-2 block text-[14px]">{c.question || c.summary}</span>}
            {c.outcome === "booked" && c.booking_starts_at && <span className="mt-1 block text-[13px] text-muted">Booked {when(c.booking_starts_at)}{c.booking_project ? ` · ${c.booking_project}` : ""}</span>}
          </span>
          <Tag tone={toneOf(c)}>{outcomeLabel(c.outcome, c.urgent)}</Tag>
        </button>
        {isOpen && (
          <div className="flex flex-col gap-3 border-t border-line/70 px-4 pb-4 pt-3">
            {c.from_number && <a className="text-[14px] font-semibold text-brand" href={`tel:${c.from_number}`}>Call {c.from_number}</a>}
            {c.caller_email && <p className="text-[14px]"><span className="font-semibold">Email: </span><a className="underline" href={`mailto:${c.caller_email}`}>{c.caller_email}</a>{c.ack_sent_at ? " (we emailed them a confirmation)" : ""}</p>}
            {c.summary && c.question && <p className="text-[14px]"><span className="font-semibold">Summary: </span>{c.summary}</p>}
            {c.transcript ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-[#F4F2EC] p-3 text-[13px] leading-relaxed">{c.transcript}</pre> : <p className="text-[13px] text-muted">No transcript yet. It appears a moment after the call ends.</p>}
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
        {err && <p role="status" className="text-sm text-bad">{err}</p>}
        {!calls && !err && <p className="text-sm text-muted">Loading…</p>}
        {calls && calls.length === 0 && <p className="text-sm text-muted">No calls yet. When someone calls, they show up here with what they wanted.</p>}
        {todo.length > 0 && <><SectionLabel>Needs a call back</SectionLabel><ul className="flex flex-col gap-3">{todo.map(row)}</ul></>}
        {rest.length > 0 && <><SectionLabel>All calls</SectionLabel><ul className="flex flex-col gap-3">{rest.map(row)}</ul></>}
      </main>
      <BottomNav active="today" store={businessName} />
    </div>
  );
}
