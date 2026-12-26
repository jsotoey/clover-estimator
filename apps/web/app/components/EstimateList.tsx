"use client";
import { useMemo, useState } from "react";
import type React from "react";
import { Avatar, money, card } from "./ui";
import { BUCKETS, bucket, initials, installSet, stage, type Bucket, type Group, type Tone } from "@/lib/stage";

export type RecentItem = {
  id: string; status: string; error: string | null; number: string | null; accepted_at: string | null; updated_at: string;
  customer: string | null; total_cents: number | null; invoices: { kind: string; status: string }[];
  install?: string | null; install_date?: string | null;
};

/** One tag + one line of status per estimate, and which filter it belongs to. */
export function describe(r: RecentItem): { tone: Tone; tag: string; sub: string; group: Group; steps: string[]; done: number } {
  const s = stage({ status: r.status, error: r.error, acceptedAt: r.accepted_at, invoices: r.invoices ?? [], install: r.install ?? null });
  let sub = s.next;
  if (installSet(r.install ?? null) && r.install_date && s.group !== "paid")
    sub = `${s.next} · install ${new Date(`${r.install_date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  return { tone: s.tone, tag: s.tag, sub, group: s.group, steps: s.steps, done: s.done };
}

/** Tile colors: amber = unfinished, red = fix, blue = waiting on the customer, green = moving / paid. */
const TILE: Record<Exclude<Bucket, "other">, { bg: string; fg: string; ring: string; icon: React.ReactNode }> = {
  fix: { bg: "bg-bad-soft", fg: "text-bad", ring: "ring-[#D9453A]", icon: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 17h.01" /></> },
  draft: { bg: "bg-[#FDF0D5]", fg: "text-[#9A6A08]", ring: "ring-[#F2B33D]", icon: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /> },
  yes: { bg: "bg-[#EAF0FD]", fg: "text-[#3B6FE0]", ring: "ring-[#3B6FE0]", icon: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> },
  deposit: { bg: "bg-[#EAF0FD]", fg: "text-[#3B6FE0]", ring: "ring-[#3B6FE0]", icon: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18" /></> },
  install: { bg: "bg-brand-soft", fg: "text-brand", ring: "ring-brand", icon: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></> },
  done: { bg: "bg-brand-soft", fg: "text-brand", ring: "ring-brand", icon: <path d="M5 12l5 5 9-10" /> },
};

const days = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 86400_000);
const isTest = (n: string | null) => /\btest\b/i.test(n ?? "");
const ACTION: Partial<Record<Bucket, string>> = { fix: "Fix", draft: "Review", yes: "Remind", deposit: "Follow up", install: "Schedule" };
const ago = (iso: string) => {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export default function EstimateList({ items, onOpen }: { items: RecentItem[] | null; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => (items ?? []).map((r) => ({
    r, d: describe(r),
    b: bucket({ status: r.status, error: r.error, acceptedAt: r.accepted_at, invoices: r.invoices ?? [], install: r.install ?? null }),
  })), [items]);
  const count = (b: Bucket) => rows.filter((x) => x.b === b).length;
  // Open on the first tile that needs you (fix, then drafts), else "Waiting for a yes".
  const [pick, setPick] = useState<Bucket | null>(null);
  const firstBusy = (["fix", "draft", "yes", "deposit", "install"] as Bucket[]).find((b) => count(b) > 0) ?? "yes";
  const sel = pick ?? firstBusy;
  const searching = !!q.trim();
  const shown = rows.filter(({ r, b }) => searching
    ? `${r.customer ?? ""} ${r.number ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())
    : b === sel);
  // Four stage tiles (plus a red one only when something's broken); Paid is a small link under them.
  const tiles = BUCKETS.filter((t) => t.key !== "done" && (t.key !== "fix" || count("fix") > 0));
  const total = (b: Bucket) => rows.filter((x) => x.b === b).reduce((n, x) => n + (x.r.total_cents ?? 0), 0);
  const selInfo = BUCKETS.find((t) => t.key === sel);

  const out = (["yes", "deposit"] as Bucket[]).reduce((n, b) => n + total(b), 0);
  const chips = BUCKETS.filter((t) => t.key !== "done" && (t.key !== "fix" || count("fix") > 0));
  const label: Record<string, string> = { fix: "Fix", draft: "Drafts", yes: "Waiting", deposit: "Deposit", install: "Installs", done: "Paid" };
  // Oldest first inside the waiting stages, so what's stuck longest is on top.
  const ordered = [...shown].sort((x, y) => (["yes", "deposit", "install"].includes(sel) && !searching ? Date.parse(x.r.updated_at) - Date.parse(y.r.updated_at) : 0));

  return (
    <div className="flex flex-col gap-3.5 px-4 pb-6 pt-1">
      <div className={`${card} flex items-baseline justify-between gap-3 px-4 py-3.5`}>
        <span className="min-w-0">
          <span className="block font-display text-[26px] font-bold leading-none tabular-nums">{items === null ? "–" : money(out)}</span>
          <span className="mt-1 block text-[13px] text-muted">waiting on customers</span>
        </span>
        <button onClick={() => { setPick("done"); setQ(""); }} aria-pressed={!searching && sel === "done"} className={`shrink-0 rounded-2xl px-3 py-1.5 text-right transition active:scale-[.97] ${!searching && sel === "done" ? "bg-brand-soft" : ""}`}>
          <span className="block text-[16px] font-bold tabular-nums text-brand">{items === null ? "–" : money(total("done"))}</span>
          <span className="block text-[12px] text-muted">collected ›</span>
        </button>
      </div>

      <div className="flex gap-1.5" role="tablist" aria-label="Estimate stages">
        {chips.map((t) => {
          const on = !searching && sel === t.key;
          const n = count(t.key);
          return (
            <button key={t.key} role="tab" aria-selected={on} onClick={() => { setPick(t.key); setQ(""); }}
              className={`flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2 text-[13px] font-semibold transition active:scale-[.97] ${on ? "bg-brand-soft text-brand-dark ring-1 ring-brand/30" : "bg-white text-ink shadow-[0_1px_2px_rgba(20,24,27,.06)]"} ${t.key === "fix" && !on ? "text-bad" : ""}`}>
              {label[t.key] ?? t.label}
              <span className={`text-[13px] font-medium tabular-nums ${on ? "text-brand-dark" : "text-muted"}`}>{items === null ? "–" : n}</span>
            </button>
          );
        })}
      </div>

      <div className="relative">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <label htmlFor="q" className="sr-only">Search estimates</label>
        <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number"
          className="h-12 w-full rounded-2xl bg-white pl-10 pr-3.5 text-[15px] shadow-[0_1px_2px_rgba(20,24,27,.06)] outline-none focus:ring-2 focus:ring-brand" />
      </div>

      {items === null && <p className="py-8 text-center text-sm text-muted">Loading…</p>}
      {items !== null && shown.length === 0 && (
        <p className={`${card} p-5 text-center text-[15px] text-muted`}>{!items.length ? "No estimates yet." : searching ? "No match." : selInfo?.empty}{!searching && <a href="/new" className="mt-3 flex h-11 items-center justify-center rounded-full bg-brand text-[14px] font-semibold text-white">Start an estimate</a>}</p>
      )}
      <div className={`${card} divide-y divide-line/70 overflow-hidden ${shown.length ? "" : "hidden"}`}>
        {ordered.map(({ r, d, b }) => {
          const age = days(r.updated_at);
          const stale = age >= 3 && (b === "yes" || b === "deposit");
          const act = ACTION[b];
          return (
            <button key={r.id} onClick={() => onOpen(r.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition active:bg-paper">
              <Avatar text={initials(r.customer)} tone={b === "fix" ? "bad" : b === "draft" || stale ? "warn" : b === "done" || b === "install" ? "good" : "plain"} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[15px] font-semibold">{r.customer ?? "No customer yet"}</span>
                  {isTest(r.customer) && <span className="shrink-0 rounded-full bg-[#EEF0F3] px-1.5 text-[10px] font-bold text-muted">TEST</span>}
                </span>
                <span className={`truncate text-[13px] ${b === "fix" ? "text-bad" : "text-muted"}`}>{d.sub}</span>
                {b !== "done" && b !== "draft" && b !== "fix" && (
                  <span className={`text-[12px] font-semibold ${stale ? "text-warn" : "text-muted"}`}>{stale ? `No movement in ${age} days` : `Updated ${ago(r.updated_at)}`}</span>
                )}
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-display text-[16px] font-bold tabular-nums">{r.total_cents != null ? money(r.total_cents) : ""}</span>
                {act && <span className={`rounded-full px-2.5 py-1 text-[12px] font-bold ${stale || b === "fix" ? "bg-warn-soft text-warn" : "bg-brand-soft text-brand"}`}>{act}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
