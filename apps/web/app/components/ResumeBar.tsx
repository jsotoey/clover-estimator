"use client";
import { useEffect, useState } from "react";
import { stage } from "@/lib/stage";
import { money } from "./ui";

/** The estimate you last worked on, per store, so every screen can offer "pick up where you left off". */
const KEY = "fixro.current";
type Saved = { id: string; store: string; at: number };

export function rememberCurrent(id: string, store: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ id, store, at: Date.now() } satisfies Saved)); } catch { /* private mode */ }
}
function readCurrent(): Saved | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v?.id ? v : null; } catch { return null; }
}
function forget() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

type Info = { id: string; name: string; next: string; draft: boolean; done: boolean; tone: string; totalCents: number | null };

/** A bar just above the bottom menu: what you're working on, and one tap back to it. */
export default function ResumeBar({ store, exceptId }: { store: string; exceptId?: string | null }) {
  const [info, setInfo] = useState<Info | null>(null);

  useEffect(() => {
    const cur = readCurrent();
    if (!cur || cur.store !== store || cur.id === exceptId) { setInfo(null); return; }
    let live = true;
    (async () => {
      const r = await fetch(`/api/estimates/${cur.id}`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok) { if (r?.status === 404) forget(); return; }
      const d = await r.json();
      const draft = ["drafting", "ready_for_review"].includes(d.status);
      const firstLine = (d.chat as { role: string; text: string }[] | undefined)?.find((m) => m.role === "user")?.text;
      const name = d.estimate?.customer?.name || (firstLine ? firstLine.slice(0, 40) + (firstLine.length > 40 ? "…" : "") : "New estimate");
      const st = stage({ status: d.status, error: d.error, acceptedAt: d.acceptedAt ?? null, invoices: d.invoices ?? [], install: d.install?.status ?? null });
      if (live) setInfo({ id: cur.id, name, next: draft ? (d.status === "ready_for_review" ? "Ready to review and send" : "Not finished yet") : st.next,
        draft, done: st.group === "paid", tone: st.tone, totalCents: d.computed?.totalCents ?? null });
    })();
    return () => { live = false; };
  }, [store, exceptId]);

  if (!info) return null;
  // Amber = an estimate you haven't finished (the design's "always on top of the bottom menu" bar).
  // After it's sent it becomes a quieter dark bar that tracks where it is.
  const amber = info.draft;
  return (
    <div className="px-3 pb-2">
      <div className={`flex items-center gap-1 rounded-[18px] ${amber ? "bg-[#F2B33D] text-ink shadow-[0_10px_24px_rgba(242,179,61,.45)]" : "bg-[#14181B] text-white shadow-[0_8px_20px_rgba(20,24,27,.22)]"}`}>
        <a href={`/estimates?id=${info.id}`} className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pl-3.5 pr-2">
          {amber ? (
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
          ) : (
            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${info.tone === "bad" ? "bg-[#FF8A7A]" : info.done ? "bg-[#7FD1A3]" : "bg-[#9DBBE6]"}`} />
          )}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={`text-[11px] font-bold uppercase tracking-[0.06em] ${amber ? "opacity-70" : "text-white/55"}`}>{amber ? "Unfinished estimate" : info.done ? "Last estimate" : "Tracking"}</span>
            <span className="truncate text-[14px] font-bold">
              {info.name}{info.totalCents != null && <span className={amber ? "font-semibold opacity-80" : "font-normal text-white/70"}> · {money(info.totalCents)}</span>}
            </span>
            {!amber && <span className="truncate text-[12px] text-white/70">{info.next}</span>}
          </span>
          <span className={`shrink-0 rounded-xl px-3 py-2 text-[13px] font-bold ${amber ? "bg-[#14181B] text-white" : "bg-white text-ink"}`}>{amber ? "Continue" : "Open"}</span>
        </a>
        <button onClick={() => { forget(); setInfo(null); }} aria-label="Hide this" className={`mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${amber ? "text-ink/50 hover:text-ink" : "text-white/50 hover:text-white"}`}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    </div>
  );
}
