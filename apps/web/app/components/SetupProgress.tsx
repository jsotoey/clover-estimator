"use client";
import { useCallback, useEffect, useState } from "react";
import type { ActionKey, ItemState, SetupStep, StepStatus } from "@ce/core";
import { card } from "./ui";

interface StoreRow { id: number; name: string; slug: string }
interface Payload { store: StoreRow; steps: SetupStep[]; summary: { ready: number; total: number; next: string | null } }

const TAG: Record<StepStatus, [string, string]> = {
  ready: ["Ready", "bg-brand-soft text-brand-dark"],
  attn: ["Needs you", "bg-warn-soft text-warn"],
  todo: ["Not started", "bg-[#EEF0F3] text-ink"],
  wait: ["Waiting", "bg-[#EEF0F3] text-muted"],
};
const DOT: Record<ItemState, string> = { ok: "bg-brand", bad: "bg-bad", todo: "bg-[#C9CED6]" };

/** Setup progress for each store: eight dropdown steps, each opens in place with sub-steps, the why, and what is connected. */
export default function SetupProgress() {
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [id, setId] = useState<number | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (storeId: number) => {
    const r = await fetch(`/api/stores/setup?id=${storeId}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error ?? "Could not load setup."); return; }
    setMsg(""); setData(j as Payload);
  }, []);

  useEffect(() => {
    fetch("/api/stores", { cache: "no-store" }).then((r) => r.json()).then((j: { stores?: StoreRow[]; current?: number }) => {
      const list = j.stores ?? [];
      setStores(list);
      if (list.length) setId(list.find((s) => s.id === j.current)?.id ?? list[0].id);
    }).catch(() => setMsg("Could not load stores."));
  }, []);
  useEffect(() => { if (id !== null) { setData(null); setOpen(null); load(id); } }, [id, load]);

  async function act(key: ActionKey) {
    if (!data) return;
    if (key === "settings") { window.location.href = "/stores"; return; }
    if (key === "clover") { window.location.href = "/clover"; return; }
    if (key === "booking_page") { window.open(`/book/${data.store.slug}`, "_blank"); return; }
    if (key === "calendar_create") {
      setBusy(true); setMsg("");
      const r = await fetch("/api/stores/booking-calendar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: data.store.id }) });
      const j = await r.json().catch(() => ({}));
      setBusy(false);
      setMsg(r.ok ? "The booking calendar is ready." : j.error ?? "Could not make the calendar.");
      await load(data.store.id);
    }
  }

  const pct = data ? Math.round((data.summary.ready / data.summary.total) * 100) : 0;
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-5">
      <div className="flex items-center justify-between">
        <h1 className="text-[22px] font-bold text-ink">Setup progress</h1>
        <a href="/stores" className="text-[13px] font-semibold text-brand">Stores</a>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {stores.map((s) => (
          <button key={s.id} role="tab" aria-selected={s.id === id} onClick={() => setId(s.id)}
            className={`h-10 rounded-full px-4 text-[14px] font-semibold ${s.id === id ? "bg-ink text-white" : "border border-edge bg-white text-ink"}`}>{s.name}</button>
        ))}
      </div>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {!data && !msg && <p className="text-sm text-muted">Checking…</p>}
      {data && (
        <>
          <div className={`${card} flex flex-col gap-2 p-4`}>
            <div className="flex items-baseline justify-between">
              <p className="text-[15px] font-semibold text-ink">{data.summary.ready} of {data.summary.total} steps ready</p>
              {data.summary.next && <p className="text-[13px] text-muted">Next: {data.summary.next}</p>}
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#E6E9EE]" role="img" aria-label={`${pct}% ready`}><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
          </div>
          <ul className="flex flex-col gap-3">
            {data.steps.map((st, i) => {
              const isOpen = open === st.id;
              const [label, cls] = TAG[st.status];
              const done = st.subs.filter((u) => u.done).length;
              return (
                <li key={st.id} className={card}>
                  <button className="flex w-full items-center gap-3 p-4 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : st.id)}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EEF0F3] text-[14px] font-bold text-ink">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold text-ink">{st.title}</span>
                      <span className="block truncate text-[13px] text-muted">{st.sum}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${cls}`}>{label}</span>
                    <span aria-hidden className="text-muted">{isOpen ? "▾" : "▸"}</span>
                  </button>
                  {isOpen && (
                    <div className="flex flex-col gap-4 border-t border-edge p-4 text-[14px] text-ink">
                      <p>{st.desc}</p>
                      <section><h3 className="mb-1 text-[12px] font-bold uppercase tracking-wide text-muted">Why we do this</h3><p>{st.why}</p></section>
                      <section>
                        <h3 className="mb-1 text-[12px] font-bold uppercase tracking-wide text-muted">What needs to happen ({done} of {st.subs.length} done)</h3>
                        <ol className="flex flex-col gap-1.5">
                          {st.subs.map((u, k) => (
                            <li key={k} className="flex gap-2"><span aria-hidden className={u.done ? "text-brand" : "text-muted"}>{u.done ? "✓" : "○"}</span><span className={u.done ? "text-muted" : ""}>{k + 1}. {u.t}</span></li>
                          ))}
                        </ol>
                      </section>
                      <section>
                        <h3 className="mb-1 text-[12px] font-bold uppercase tracking-wide text-muted">Checked just now</h3>
                        <ul className="flex flex-col gap-1">
                          {st.items.map((it) => (
                            <li key={it.l} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${DOT[it.s]}`} /><span className="flex-1">{it.l}</span><span className="text-muted">{it.v}</span></li>
                          ))}
                        </ul>
                      </section>
                      <section>
                        <h3 className="mb-1 text-[12px] font-bold uppercase tracking-wide text-muted">Accounts and emails connected</h3>
                        <dl className="flex flex-col gap-1">
                          {st.accts.map((a, k) => (<div key={k} className="flex justify-between gap-3"><dt className="text-muted">{a.l}</dt><dd className="break-all text-right font-medium">{a.v}</dd></div>))}
                        </dl>
                      </section>
                      {st.actions.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {st.actions.map((a) => (
                            <button key={a.label} disabled={busy} onClick={() => act(a.key)}
                              className={a.primary ? "h-11 rounded-full bg-brand px-4 text-[14px] font-semibold text-white disabled:opacity-50" : "h-11 rounded-full border border-edge bg-white px-4 text-[14px] font-semibold text-ink disabled:opacity-50"}>{a.label}</button>
                          ))}
                        </div>
                      )}
                      <p className="text-[13px] text-muted">{st.help}</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <button onClick={() => id !== null && load(id)} className="self-center text-[13px] font-semibold text-brand">Check again</button>
        </>
      )}
    </main>
  );
}
