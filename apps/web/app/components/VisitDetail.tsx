"use client";
import { useCallback, useEffect, useState } from "react";
import { visitState } from "@/lib/visitState";
import { Reschedule, type Visit } from "./VisitsList";
import { TopBar, BottomNav, SectionLabel, Tag, card, btnPrimary, btnSecondary, type Tone } from "./ui";

const TZ = "America/New_York";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, ...o });

export default function VisitDetail({ id, businessName }: { id: string; businessName: string }) {
  const [v, setV] = useState<Visit | null | undefined>(undefined);
  const [calendar, setCalendar] = useState<"google" | "clover">("clover");
  const [signature, setSignature] = useState<string | null>(null);
  const [base, setBase] = useState("");
  const [msg, setMsg] = useState("");
  const [moving, setMoving] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/bookings", { cache: "no-store" });
    if (r.status === 401) return void (location.href = "/");
    if (!r.ok) return;
    const j = await r.json();
    setV((j.bookings as Visit[]).find((x) => x.id === id) ?? null);
    setCalendar(j.calendar === "google" ? "google" : "clover");
    setSignature(j.signature ?? null);
    setBase(j.manageBase || location.origin);
  }, [id]);
  useEffect(() => { void load(); const t = setInterval(load, 20_000); return () => clearInterval(t); }, [load]);

  async function post(body: Record<string, unknown>) {
    const r = await fetch(`/api/bookings/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j };
  }
  async function cancel() {
    if (!confirm(calendar === "google" ? "Cancel this visit? It comes off your calendar, the time reopens on your booking page, and the customer is emailed." : "Cancel this visit? This frees the time on your booking page. If it's on the Clover calendar, remove it there too.")) return;
    const { ok, j } = await post({ action: "cancel" });
    setMsg(ok ? `Visit cancelled.${j.emailed ? " The customer was emailed." : ""}` : j.error ?? "That didn't work.");
    void load();
  }

  const back = <TopBar title="Visit" business={businessName} backHref="/visits" />;
  if (v === undefined) return <main className="mx-auto min-h-dvh max-w-2xl bg-paper pb-28">{back}<p className="p-6 text-muted">Loading…</p></main>;
  if (v === null) return <main className="mx-auto min-h-dvh max-w-2xl bg-paper pb-28">{back}<p className="p-6">We couldn&apos;t find that visit. <a href="/visits" className="font-semibold text-brand underline">Back to visits</a></p></main>;

  const st = visitState(v, Date.now(), calendar);
  const tone: Tone = st.tone === "info" ? "plain" : st.tone;
  const digits = v.phone.replace(/\D/g, "");
  const addr = `${v.street}${v.unit ? `, ${v.unit}` : ""}, ${v.city} ${v.zip}`;
  const link = `${base}/manage/${v.id}`;
  const first = v.first_name;
  const ask = `Hi ${first}, it's ${businessName}. If you can, send a few photos of the job here so we come prepared: ${link}`;
  const cancelled = v.status === "cancelled";
  const cleaned = v.details.replace(/^Booked by phone\.\s*/i, "").trim();

  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-paper pb-32">
      {back}
      <div className="flex flex-col gap-4 px-4">
        {msg && <p className="rounded-xl bg-brand-soft px-3.5 py-3 text-sm text-brand-dark">{msg}</p>}

        <section className={`${card} flex flex-col gap-1.5 p-5`}>
          <div className="flex items-start justify-between gap-3">
            <p className="font-display text-2xl font-bold leading-tight">{v.first_name} {v.last_name}</p>
            <Tag tone={tone}>{st.label}</Tag>
          </div>
          <p className="text-[17px] font-semibold">{fmt(v.starts_at, { weekday: "long", month: "long", day: "numeric" })}</p>
          <p className="text-muted">{fmt(v.starts_at, { hour: "numeric", minute: "2-digit" })} · {v.minutes} minutes · {v.project_type}</p>
          <p className="text-muted">{addr}</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <a className={btnSecondary} href={`tel:${digits}`}>Call</a>
            <a className={btnSecondary} href={`sms:${digits}`}>Text</a>
            <a className={btnSecondary} href={`https://maps.google.com/?q=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer">Map</a>
          </div>
          <p className="mt-1 text-sm text-muted">{v.phone} · {v.email}</p>
          {v.error && <p className="rounded-xl bg-bad-soft p-2.5 text-sm text-bad">{v.error}</p>}
        </section>

        <section className={`${card} flex flex-col gap-2 p-5`}>
          <SectionLabel>What they told us</SectionLabel>
          <p className="whitespace-pre-wrap text-[16px] leading-relaxed">{cleaned || "Nothing else yet."}</p>
        </section>

        <section className={`${card} flex flex-col gap-3 p-5`}>
          <SectionLabel>Photos ({v.photos.length})</SectionLabel>
          {v.photos.length === 0 ? <p className="text-[15px] text-muted">No photos yet.</p> : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {v.photos.map((p) => (
                <button key={p} type="button" onClick={() => setZoom(p)} className="aspect-square overflow-hidden rounded-2xl border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p} alt="Customer photo" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
          {!cancelled && (
            <div className="mt-1 flex flex-col gap-2 border-t border-line pt-3">
              <p className="text-sm font-semibold">Ask for photos or more details</p>
              <p className="text-[13px] text-muted">They open their private visit page and can add photos and notes there.</p>
              <div className="grid grid-cols-2 gap-2">
                <a className={btnSecondary} href={`sms:${digits}?&body=${encodeURIComponent(ask)}`}>Text them</a>
                <a className={btnSecondary} href={`mailto:${v.email}?subject=${encodeURIComponent("Photos for your visit")}&body=${encodeURIComponent(ask)}`}>Email them</a>
              </div>
              <button className={btnSecondary} onClick={async () => { try { await navigator.clipboard.writeText(link); setMsg("Their visit link is copied."); } catch { setMsg(link); } }}>Copy their link</button>
            </div>
          )}
        </section>

        {!cancelled && (
          <section className="flex flex-col gap-2">
            {v.estimate_id
              ? <a className={`${btnPrimary} text-center`} href={`/estimates?id=${v.estimate_id}`}>Open the estimate</a>
              : <a className={`${btnPrimary} text-center`} href={`/new?visit=${v.id}`}>Start estimate</a>}
            {(v.status === "failed" || v.status === "test_run") && !st.past && <button className={btnSecondary} onClick={async () => { await post({ action: "retry" }); setMsg("Trying again…"); void load(); }}>Try again</button>}
            {moving ? (
              <Reschedule visit={v} store={businessName} signature={signature} onDone={(m) => { setMoving(false); if (m) setMsg(m); void load(); }} />
            ) : v.status !== "booking" && (
              <div className="grid grid-cols-2 gap-2">
                <button className={btnSecondary} onClick={() => setMoving(true)}>Reschedule</button>
                {!st.past && <button className={btnSecondary} onClick={cancel}>Cancel visit</button>}
              </div>
            )}
          </section>
        )}
      </div>

      {zoom && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="Customer photo, large" className="max-h-full max-w-full rounded-xl object-contain" />
          <button type="button" aria-label="Close" className="absolute right-4 top-4 h-11 w-11 rounded-full bg-white/90 text-xl font-bold" onClick={() => setZoom(null)}>×</button>
        </div>
      )}
      <BottomNav active="visits" />
    </main>
  );
}
