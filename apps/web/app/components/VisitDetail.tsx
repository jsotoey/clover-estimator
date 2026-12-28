"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { visitState } from "@/lib/visitState";
import { Reschedule, type Visit } from "./VisitsList";
import EditVisit from "./EditVisit";
import { TopBar, BottomNav, SectionLabel, Tag, card, btnPrimary, type Tone } from "./ui";

const TZ = "America/New_York";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, ...o });
const phoneLabel = (p: string) => { const d = p.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p; };

const ICON = {
  call: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />,
  text: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  map: <><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
};

function Action({ icon, label, href, onClick }: { icon: keyof typeof ICON; label: string; href?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-brand shadow-[0_1px_2px_rgba(20,24,27,.08)]">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICON[icon]}</svg>
      </span>
      <span className="text-[12px] font-semibold text-ink">{label}</span>
    </>
  );
  const cls = "flex flex-1 flex-col items-center gap-1.5 active:opacity-70";
  return href ? <a className={cls} href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{inner}</a> : <button className={cls} onClick={onClick}>{inner}</button>;
}

function Row({ label, children, href }: { label: string; children: ReactNode; href?: string }) {
  const body = (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <span className="shrink-0 text-[13px] text-muted">{label}</span>
      <span className="min-w-0 text-right text-[15px] font-medium text-ink">{children}</span>
    </div>
  );
  return href ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="block active:bg-paper">{body}</a> : body;
}

export default function VisitDetail({ id, businessName }: { id: string; businessName: string }) {
  const [v, setV] = useState<Visit | null | undefined>(undefined);
  const [calendar, setCalendar] = useState<"google" | "clover">("clover");
  const [signature, setSignature] = useState<string | null>(null);
  const [base, setBase] = useState("");
  const [msg, setMsg] = useState("");
  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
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
    return { ok: r.ok, j: await r.json().catch(() => ({})) };
  }
  async function cancel() {
    if (!confirm(calendar === "google" ? "Cancel this visit? It comes off your calendar, the time reopens on your booking page, and the customer is emailed." : "Cancel this visit? This frees the time on your booking page. If it's on the Clover calendar, remove it there too.")) return;
    const { ok, j } = await post({ action: "cancel" });
    setMsg(ok ? `Visit cancelled.${j.emailed ? " The customer was emailed." : ""}` : j.error ?? "That didn't work.");
    void load();
  }

  const shell = (title: string, body: ReactNode, right?: ReactNode) => (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-paper">
      <TopBar title={title} business={businessName} backHref="/visits" right={right} />
      <main className="flex flex-1 flex-col gap-4 px-3 pb-6 pt-1">{body}</main>
      <BottomNav active="visits" store={businessName} />
    </div>
  );
  if (v === undefined) return shell("Visit", <p className="px-2 text-muted">Loading…</p>);
  if (v === null) return shell("Visit", <p className="px-2">We couldn&apos;t find that visit. <a href="/visits" className="font-semibold text-brand underline">Back to visits</a></p>);

  const st = visitState(v, Date.now(), calendar);
  const tone: Tone = st.tone === "info" ? "plain" : st.tone;
  const digits = v.phone.replace(/\D/g, "");
  const addr = `${v.street}${v.unit ? `, ${v.unit}` : ""}, ${v.city} ${v.zip}`;
  const link = `${base}/manage/${v.id}`;
  const ask = `Hi ${v.first_name}, it's ${businessName}. If you can, send a few photos of the job here so we come prepared: ${link}`;
  const cancelled = v.status === "cancelled";
  const note = v.details.replace(/^Booked by phone\.\s*/i, "").trim();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-paper">
      <TopBar title={`${v.first_name} ${v.last_name}`} business={businessName} backHref="/visits" right={<Tag tone={tone}>{st.label}</Tag>} />
      <main className="flex flex-1 flex-col gap-5 px-3 pb-6 pt-1">
        {msg && <p role="status" className="rounded-xl bg-brand-soft px-3.5 py-3 text-sm text-brand-dark">{msg}</p>}

        <section className="px-2">
          <p className="font-display text-[26px] font-bold leading-tight tracking-[-0.02em]">{fmt(v.starts_at, { weekday: "short", month: "short", day: "numeric" })}</p>
          <p className="mt-0.5 text-[17px] text-muted">{fmt(v.starts_at, { hour: "numeric", minute: "2-digit" })} · {v.minutes} min · {v.project_type}</p>
        </section>

        <div className="flex gap-2 px-1">
          <Action icon="call" label="Call" href={`tel:${digits}`} />
          <Action icon="text" label="Text" href={`sms:${digits}`} />
          <Action icon="mail" label="Email" href={`mailto:${v.email}`} />
          <Action icon="map" label="Directions" href={`https://maps.google.com/?q=${encodeURIComponent(addr)}`} />
        </div>

        {!cancelled && (v.estimate_id
          ? <a className={`${btnPrimary} text-center`} href={`/estimates?id=${v.estimate_id}`}>Open the estimate</a>
          : <a className={`${btnPrimary} text-center`} href={`/new?visit=${v.id}`}>Start estimate</a>)}

        {v.error && (
          <p className="flex items-start gap-2 rounded-2xl bg-warn-soft px-3.5 py-3 text-[13px] leading-snug text-warn">
            <span aria-hidden="true" className="mt-px font-bold">!</span><span>{v.error}</span>
          </p>
        )}

        <section className="flex flex-col gap-2">
          <SectionLabel>Details</SectionLabel>
          <div className={`${card} divide-y divide-line overflow-hidden`}>
            <Row label="Address" href={`https://maps.google.com/?q=${encodeURIComponent(addr)}`}>{v.street}{v.unit ? `, ${v.unit}` : ""}<br /><span className="text-muted">{v.city} {v.zip}</span></Row>
            <Row label="Phone" href={`tel:${digits}`}>{phoneLabel(v.phone)}</Row>
            <Row label="Email" href={`mailto:${v.email}`}><span className="break-all">{v.email}</span></Row>
            {note && <div className="px-4 py-3"><p className="text-[13px] text-muted">They said</p><p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{note}</p></div>}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <SectionLabel>Photos{v.photos.length ? ` · ${v.photos.length}` : ""}</SectionLabel>
            {!cancelled && <button className="text-[13px] font-semibold text-brand" onClick={() => setAsking(!asking)} aria-expanded={asking}>{asking ? "Close" : "Ask for more"}</button>}
          </div>
          {v.photos.length > 0 ? (
            <div className="-mx-3 flex snap-x gap-2.5 overflow-x-auto px-3 pb-1">
              {v.photos.map((p) => (
                <button key={p} type="button" onClick={() => setZoom(p)} className="h-36 w-36 shrink-0 snap-start overflow-hidden rounded-2xl border border-line bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p} alt="Customer photo" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : (
            <p className={`${card} px-4 py-5 text-center text-[14px] text-muted`}>No photos yet.</p>
          )}
          {asking && (
            <div className={`${card} flex flex-col gap-1 p-2`}>
              <a className="rounded-xl px-3 py-3 text-[15px] font-semibold active:bg-paper" href={`sms:${digits}?&body=${encodeURIComponent(ask)}`}>Text them the link</a>
              <a className="rounded-xl px-3 py-3 text-[15px] font-semibold active:bg-paper" href={`mailto:${v.email}?subject=${encodeURIComponent("Photos for your visit")}&body=${encodeURIComponent(ask)}`}>Email them the link</a>
              <button className="rounded-xl px-3 py-3 text-left text-[15px] font-semibold active:bg-paper" onClick={async () => { try { await navigator.clipboard.writeText(link); setMsg("Their visit link is copied."); } catch { setMsg(link); } setAsking(false); }}>Copy their link</button>
              <p className="px-3 pb-2 pt-1 text-[12px] text-muted">They open their private visit page and add photos and notes there.</p>
            </div>
          )}
        </section>

        {!cancelled && editing && (
          <EditVisit visit={v} onDone={(m) => { setEditing(false); if (m) setMsg(m); void load(); }} />
        )}
        {!cancelled && !editing && (
          moving ? (
            <Reschedule visit={v} store={businessName} signature={signature} onDone={(m) => { setMoving(false); if (m) setMsg(m); void load(); }} />
          ) : v.status !== "booking" && (
            <div className="flex items-center justify-center gap-6 pt-1 text-[15px] font-semibold">
              {(v.status === "failed" || v.status === "test_run") && !st.past && <button className="text-brand" onClick={async () => { await post({ action: "retry" }); setMsg("Trying again…"); void load(); }}>Try again</button>}
              <button className="text-brand" onClick={() => setEditing(true)}>Edit details</button>
              <button className="text-brand" onClick={() => setMoving(true)}>Reschedule</button>
              {!st.past && <button className="text-bad" onClick={cancel}>Cancel visit</button>}
            </div>
          )
        )}
      </main>

      {zoom && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="Customer photo, large" className="max-h-full max-w-full rounded-xl object-contain" />
          <button type="button" aria-label="Close" className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] h-11 w-11 rounded-full bg-white/90 text-xl font-bold" onClick={() => setZoom(null)}>×</button>
        </div>
      )}
      <BottomNav active="visits" store={businessName} />
    </div>
  );
}
