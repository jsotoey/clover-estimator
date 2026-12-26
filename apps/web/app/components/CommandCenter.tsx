"use client";
import { useCallback, useEffect, useState } from "react";
import { TopBar, SectionLabel, Tag, card, btnPill, btnPillBrand, money, fmtWhen } from "./ui";
import StoreSwitcher from "./StoreSwitcher";

interface Call {
  call_id: string; merchant_id: number; store: string; started_at: string; seconds: number; from_number: string | null; caller_name: string | null;
  outcome: string | null; urgent: boolean; summary: string | null; transcript: string | null;
  tags: string[] | null; cost_cents: number | null; went_well: string | null; went_wrong: string | null; fix: string | null; ai: boolean | null;
  fix_applied: boolean | null; fix_note: string | null; reviewed: boolean;
}
interface Data {
  stores: { id: number; name: string }[]; days: number; tagInfo: Record<string, { label: string; fix: string }>;
  summary: { calls: number; minutes: number; costCents: number; withProblems: number; tagCounts: Record<string, number> }; calls: Call[];
}

const dur = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const OUTCOME: Record<string, string> = { booked: "Booked", message: "Message", urgent: "Urgent", transferred: "Wanted a person", info: "No booking", no_answer: "Hung up" };

export default function CommandCenter({ businessName }: { businessName: string }) {
  const [store, setStore] = useState<number | null>(null);
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/command/calls?days=${days}${store ? `&store=${store}` : ""}`, { cache: "no-store" });
    if (r.status === 401) return void (location.href = "/");
    if (r.ok) setData(await r.json());
  }, [days, store]);
  useEffect(() => { void load(); }, [load]);

  async function review(callId?: string) {
    setBusy(callId ?? "all"); setMsg("");
    const r = await fetch("/api/command/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(callId ? { callId } : {}) });
    const j = await r.json().catch(() => ({}));
    setBusy("");
    setMsg(r.ok ? (callId ? "Reviewed." : `Reviewed ${j.reviewed} call${j.reviewed === 1 ? "" : "s"}${j.more ? ". Tap again for more." : "."}`) : "That didn't work.");
    void load();
  }
  async function fix(c: Call, applied: boolean, note: string) {
    await fetch("/api/command/fix", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ callId: c.call_id, applied, note }) });
    void load();
  }

  const chip = (on: boolean) => `rounded-full border px-3.5 py-2 text-sm font-semibold ${on ? "border-brand bg-brand text-white" : "border-edge bg-white"}`;
  const tiles = data ? [
    ["Calls", String(data.summary.calls)],
    ["Minutes", String(data.summary.minutes)],
    ["Est. cost", money(data.summary.costCents)],
    ["With a problem", data.summary.calls ? `${data.summary.withProblems} of ${data.summary.calls}` : "0"],
  ] : [];
  const counts = data ? Object.entries(data.summary.tagCounts).sort((a, b) => b[1] - a[1]) : [];

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-16">
      <TopBar title="Command" business={<StoreSwitcher name={businessName} admin />} backHref="/" />
      <p className="text-sm text-muted">How the phone assistant is doing. Only you can see this.</p>

      <div className="flex flex-wrap gap-2">
        <button className={chip(store === null)} onClick={() => setStore(null)}>All stores</button>
        {data?.stores.map((s) => <button key={s.id} className={chip(store === s.id)} onClick={() => setStore(s.id)}>{s.name}</button>)}
      </div>
      <div className="flex gap-2">
        {[7, 30, 90].map((d) => <button key={d} className={chip(days === d)} onClick={() => setDays(d)}>{d} days</button>)}
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tiles.map(([k, v]) => (
              <div key={k} className={`${card} p-4`}><p className="text-xs font-semibold uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-2xl font-bold">{v}</p></div>
            ))}
          </div>
          <p className="-mt-2 text-xs text-muted">Cost is an estimate from call length at the voice service&apos;s per-minute rate.</p>

          <section className={`${card} flex flex-col gap-2 p-4`}>
            <SectionLabel>Pain points</SectionLabel>
            {counts.length === 0 ? <p className="text-[15px] text-muted">None found in this period.</p> : counts.map(([t, n]) => (
              <div key={t} className="flex items-center justify-between gap-3 text-[15px]"><span>{data.tagInfo[t]?.label ?? t}</span><span className="font-bold">{n}</span></div>
            ))}
          </section>

          <div className="flex items-center gap-3">
            <button className={btnPillBrand} disabled={busy === "all"} onClick={() => review()}>{busy === "all" ? "Reviewing…" : "Review calls without a review"}</button>
            {msg && <span className="text-sm text-muted">{msg}</span>}
          </div>

          <section className="flex flex-col gap-3">
            <SectionLabel>Calls</SectionLabel>
            {data.calls.length === 0 && <p className="text-[15px] text-muted">No calls in this period.</p>}
            {data.calls.map((c) => {
              const isOpen = open === c.call_id;
              return (
                <div key={c.call_id} className={`${card} p-4`}>
                  <button className="flex w-full flex-col gap-1.5 text-left" onClick={() => setOpen(isOpen ? null : c.call_id)} aria-expanded={isOpen}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{c.caller_name || c.from_number || "Unknown caller"}</span>
                      <span className="text-xs text-muted">{fmtWhen(c.started_at)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                      <span>{c.store}</span><span>·</span><span>{dur(c.seconds)}</span><span>·</span><span>{OUTCOME[c.urgent ? "urgent" : c.outcome ?? ""] ?? "Call"}</span>
                      {c.cost_cents != null && <><span>·</span><span>{money(c.cost_cents)}</span></>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {!c.reviewed ? <Tag tone="plain">Not reviewed</Tag> : (c.tags?.length ? c.tags.map((t) => <Tag key={t} tone="bad">{data.tagInfo[t]?.label ?? t}</Tag>) : <Tag tone="good">Clean</Tag>)}
                    </div>
                  </button>
                  {isOpen && (
                    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 text-[15px]">
                      {c.went_well && <div><SectionLabel>Went well</SectionLabel><p>{c.went_well}</p></div>}
                      {c.went_wrong && <div><SectionLabel>Went wrong</SectionLabel><p>{c.went_wrong}</p></div>}
                      {c.fix && (
                        <div>
                          <SectionLabel>Suggested fix</SectionLabel>
                          <p>{c.fix}</p>
                          <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
                            <input type="checkbox" checked={!!c.fix_applied} onChange={(e) => fix(c, e.target.checked, c.fix_note ?? "")} className="h-5 w-5" />
                            Fix applied
                          </label>
                          {c.fix_applied && (
                            <input defaultValue={c.fix_note ?? ""} onBlur={(e) => fix(c, true, e.target.value)} placeholder="Note, for example prompt V17"
                              className="mt-2 h-11 w-full rounded-xl border border-edge bg-white px-3 text-sm" />
                          )}
                        </div>
                      )}
                      {c.reviewed && !c.ai && !c.fix && <p className="text-sm text-muted">Tags only. The AI write-up isn&apos;t on yet for this call.</p>}
                      {c.reviewed && c.tags && c.tags.length > 0 && !c.fix && (
                        <ul className="list-disc pl-5 text-sm text-muted">{c.tags.map((t) => <li key={t}>{data.tagInfo[t]?.fix}</li>)}</ul>
                      )}
                      <button className={btnPill} disabled={busy === c.call_id} onClick={() => review(c.call_id)}>{busy === c.call_id ? "Reviewing…" : c.reviewed ? "Review again" : "Review this call"}</button>
                      <div>
                        <SectionLabel>Transcript</SectionLabel>
                        <p className="whitespace-pre-line text-sm text-neutral-700">{c.transcript ?? "No transcript."}</p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}
      {!data && <p className="text-muted">Loading…</p>}
    </main>
  );
}
