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

/** A slim bar at the top of a screen: what you're working on, and one tap back to it. */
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
  const dot = info.tone === "bad" ? "bg-[#FF8A7A]" : info.done ? "bg-[#7FD1A3]" : info.draft ? "bg-[#F4BE2C]" : "bg-[#9DBBE6]";
  return (
    <div className="px-4 pb-1 pt-1">
      <div className="flex items-center gap-1 rounded-2xl bg-[#14181B] text-white shadow-[0_6px_18px_rgba(20,24,27,.16)]">
        <a href={`/estimates?id=${info.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3">
          <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-white/55">{info.draft ? "Pick up where you left off" : info.done ? "Last estimate" : "Tracking"}</span>
            <span className="truncate text-[15px] font-semibold">
              {info.name}{info.totalCents != null && <span className="font-normal text-white/70"> · {money(info.totalCents)}</span>}
            </span>
            <span className="truncate text-[13px] text-white/70">{info.next}</span>
          </span>
          <span className="shrink-0 rounded-xl bg-white px-3 py-2 text-[13px] font-bold text-ink">{info.draft ? "Continue" : "Open"}</span>
        </a>
        <button onClick={() => { forget(); setInfo(null); }} aria-label="Hide this" className="mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/50 hover:text-white">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    </div>
  );
}
