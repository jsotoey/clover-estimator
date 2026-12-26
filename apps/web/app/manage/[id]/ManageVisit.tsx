"use client";
import { useEffect, useState } from "react";
import type { DaySlots } from "@ce/core";
import { toCloverJpeg } from "@/lib/photos";

interface Info {
  store: string; phone: string | null; changeHours: number; accent: string | null; website: string | null; firstName: string;
  cancelled: boolean; past: boolean; day: string; time: string; address: string; photoCount: number; selfServe: boolean; bookUrl: string; days: DaySlots[];
}
const dayFmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
const digits = (s: string) => s.replace(/\D/g, "");

export default function ManageVisit({ id }: { id: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [missing, setMissing] = useState(false);
  const [mode, setMode] = useState<"" | "move" | "cancel">("");
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState("");
  const [note, setNote] = useState("");
  const [pics, setPics] = useState<{ file: File; url: string }[]>([]);
  const [sent, setSent] = useState("");

  async function load() {
    const r = await fetch(`/api/manage/${id}`, { cache: "no-store" });
    if (!r.ok) { setMissing(true); return; }
    const j = (await r.json()) as Info;
    setInfo(j);
    setDay((d) => d || j.days[0]?.date || "");
  }
  useEffect(() => { void load(); }, [id]);

  async function send(body: object, done: (j: { day?: string; time?: string }) => string) {
    setBusy(true); setErr("");
    const r = await fetch(`/api/manage/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? "That didn't work. Please call or text us."); if (r.status === 409) void load(); return; }
    setResult(done(j)); setMode(""); void load();
  }

  async function pick(list: FileList | null) {
    if (!list) return;
    setErr("");
    const room = Math.max(0, 8 - (info?.photoCount ?? 0) - pics.length);
    for (const file of Array.from(list).slice(0, room)) {
      try { const jpg = await toCloverJpeg(file); setPics((p) => [...p, { file: jpg, url: URL.createObjectURL(jpg) }]); }
      catch { setErr("One photo couldn't be read. Try a different one."); }
    }
  }
  async function sendExtras() {
    setBusy(true); setErr(""); setSent("");
    const body = new FormData();
    body.append("note", note);
    for (const p of pics) body.append("photos", p.file, p.file.name);
    const r = await fetch(`/api/manage/${id}/extras`, { method: "POST", body });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? "That didn't work. Please try again or call us."); return; }
    setSent("Thank you. We got it and the team will see it before the visit.");
    setPics([]); setNote(""); void load();
  }

  if (missing) return <main className="mx-auto max-w-md p-6"><h1 className="text-2xl font-bold">We can&apos;t find that visit</h1><p className="mt-2 text-neutral-600">Please check the link in your email, or call the business.</p></main>;
  if (!info) return <main className="mx-auto max-w-md p-6 text-neutral-600">Loading…</main>;
  const accent = info.accent ?? "#1F6B45";
  const call = info.phone
    ? <>call or text <a className="font-semibold underline" style={{ color: accent }} href={`tel:${digits(info.phone)}`}>{info.phone}</a></>
    : <>reply to your confirmation email</>;
  const btn = "flex h-12 w-full items-center justify-center rounded-xl px-4 text-[15px] font-semibold disabled:opacity-50";
  const slots = info.days.find((d) => d.date === day)?.slots ?? [];

  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-5">
      <p className="text-sm font-semibold" style={{ color: accent }}>{info.store}</p>
      <h1 className="text-2xl font-bold leading-tight">{info.cancelled ? "Your visit is cancelled" : `Your visit, ${info.firstName}`}</h1>
      {result && <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-[15px] font-semibold text-green-800">{result}</p>}
      {!info.cancelled && (
        <div className="rounded-2xl border border-neutral-200 bg-white p-4">
          <p className="text-lg font-bold">{info.day} at {info.time}</p>
          <p className="mt-1 text-[15px] text-neutral-600">{info.address}</p>
          <p className="mt-1 text-[15px] text-neutral-600">Free measure, about 30 minutes. No cost and no deposit.</p>
        </div>
      )}
      {!info.cancelled && !info.past && (
        <section className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
          <p className="font-bold">Add photos and details</p>
          <p className="text-[15px] text-neutral-600">Photos of the window or glass, and anything else we should know, help us come prepared and may let us fix it on the spot. {info.photoCount > 0 ? `You have ${info.photoCount} photo${info.photoCount > 1 ? "s" : ""} with us already.` : ""}</p>
          <label className={`${btn} cursor-pointer border border-neutral-300 bg-white`}>
            Add photos
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
          </label>
          {pics.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pics.map((p) => <img key={p.url} src={p.url} alt="Your photo" className="h-16 w-16 rounded-lg object-cover" />)}
            </div>
          )}
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} placeholder="Anything else? Other glass work, window type, parking, who to ask for…"
            className="w-full rounded-xl border border-neutral-300 p-3 text-[15px]" />
          <button disabled={busy || (pics.length === 0 && !note.trim())} className={btn} style={{ background: accent, color: "#fff" }} onClick={sendExtras}>{busy ? "Sending…" : "Send to the team"}</button>
          {sent && <p role="status" className="text-[15px] font-semibold text-green-800">{sent}</p>}
        </section>
      )}
      {info.cancelled && <a href={info.bookUrl} className={btn} style={{ background: accent, color: "#fff" }}>Pick a new time</a>}

      {!info.cancelled && !info.past && info.selfServe && mode === "" && (
        <div className="flex flex-col gap-2.5">
          <button className={btn} style={{ background: accent, color: "#fff" }} onClick={() => { setMode("move"); setErr(""); setResult(""); }}>Pick a different time</button>
          <button className={`${btn} border border-neutral-300 bg-white`} onClick={() => { setMode("cancel"); setErr(""); setResult(""); }}>Cancel the visit</button>
          <p className="text-sm text-neutral-600">You can change this online until {info.changeHours} hours before the visit. After that, please {call}.</p>
        </div>
      )}
      {!info.cancelled && !info.past && !info.selfServe && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[15px] text-amber-900">
          {info.changeHours > 0 ? `Online changes close ${info.changeHours} hours before the visit. ` : ""}To change or cancel, please {call}.
        </p>
      )}

      {mode === "move" && (
        <section className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
          <p className="font-bold">Pick a new day and time</p>
          {info.days.length === 0 ? <p className="text-neutral-600">No open times right now. Please {call}.</p> : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {info.days.filter((d) => d.slots.length).map((d) => (
                  <button key={d.date} onClick={() => setDay(d.date)} aria-pressed={day === d.date}
                    className={`shrink-0 rounded-xl border px-3 py-2 text-sm font-semibold ${day === d.date ? "text-white" : "bg-white"}`} style={day === d.date ? { background: accent, borderColor: accent } : undefined}>
                    {dayFmt(d.date, { weekday: "short", month: "short", day: "numeric" })}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {slots.map((x) => (
                  <button key={x.start} disabled={busy} onClick={() => send({ action: "reschedule", start: x.start }, (j) => `Moved to ${j.day} at ${j.time}. We emailed you the update.`)}
                    className="h-11 rounded-xl border border-neutral-300 bg-white text-sm font-semibold disabled:opacity-50">{x.label}</button>
                ))}
              </div>
            </>
          )}
          <button className="text-sm font-semibold underline" onClick={() => setMode("")}>Never mind</button>
        </section>
      )}
      {mode === "cancel" && (
        <section className="flex flex-col gap-2.5 rounded-2xl border border-neutral-200 bg-white p-4">
          <p className="font-bold">Cancel this visit?</p>
          <button disabled={busy} className={`${btn} bg-red-700 text-white`} onClick={() => send({ action: "cancel" }, () => "Your visit is cancelled. We emailed you a confirmation.")}>{busy ? "Cancelling…" : "Yes, cancel it"}</button>
          <button className="text-sm font-semibold underline" onClick={() => setMode("")}>Keep it</button>
        </section>
      )}
      {err && <p role="alert" className="text-[15px] font-semibold text-red-700">{err}</p>}
      {info.website && <a className="text-sm text-neutral-500 underline" href={info.website}>{info.website.replace(/^https:\/\//, "")}</a>}
    </main>
  );
}
