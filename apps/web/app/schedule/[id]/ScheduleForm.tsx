"use client";
import { useEffect, useState } from "react";

type Info = { store: string; firstName: string; open: boolean; min: string; minLabel: string; picked: string | null; pickedLabel: string | null };

export default function ScheduleForm({ id }: { id: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [missing, setMissing] = useState(false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    fetch(`/api/schedule/${id}`).then(async (r) => (r.ok ? setInfo(await r.json()) : setMissing(true))).catch(() => setMissing(true));
  }, [id]);

  async function submit() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/schedule/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (r?.ok) setDone(j.label); else setErr(j.error ?? "Something went wrong. Please try again.");
  }

  const card = "mx-auto mt-10 flex max-w-md flex-col gap-4 rounded-2xl border border-line bg-white p-6";
  if (missing) return <main className={card}><h1 className="text-xl font-bold">Link not found</h1><p className="text-muted">This link isn&apos;t valid. Please call or text us.</p></main>;
  if (!info) return <main className={card}><p className="text-muted">Loading...</p></main>;
  if (done || !info.open) {
    const label = done || info.pickedLabel;
    return <main className={card}><h1 className="text-xl font-bold">You&apos;re set for {label}</h1>
      <p className="text-muted">We&apos;ll confirm by email. Need to change it? Call or text {info.store}.</p></main>;
  }
  return (
    <main className={card}>
      <h1 className="text-xl font-bold">Pick your install date{info.firstName ? `, ${info.firstName}` : ""}</h1>
      <p className="text-muted">The earliest date is {info.minLabel}, so your materials have time to arrive. If we can get them sooner, we&apos;ll let you know.</p>
      <input type="date" aria-label="Install date" min={info.min} value={date} onChange={(e) => setDate(e.target.value)}
        className="h-12 rounded-xl border border-edge px-3 text-base" />
      {err && <p className="text-sm font-semibold text-bad">{err}</p>}
      <button disabled={!date || busy} onClick={submit} className="h-12 rounded-xl bg-brand font-semibold text-white disabled:opacity-50">
        {busy ? "Saving..." : "Confirm this date"}
      </button>
    </main>
  );
}
