"use client";
import { cloverHealth } from "@/lib/cloverHealth";
import { rememberCurrent } from "./ResumeBar";
import { useEffect, useRef, useState } from "react";
import type { Estimate, PricingResult } from "@ce/core";
import { CLOVER_LIMITS } from "@ce/core";
import ReviewCard, { CHANGE_CHOICES } from "./ReviewCard";
import EstimateList, { type RecentItem } from "./EstimateList";
import { StatusBody, StatusSummary, StatusActions, nextInvoice, type StatusData } from "./EstimateStatus";
import { TopBar, BottomNav, ConnectionPill, btnPrimary, btnSecondary } from "./ui";
import { toCloverJpeg } from "@/lib/photos";
import StoreSwitcher from "./StoreSwitcher";
import { useDictation } from "@/lib/useDictation";

type Msg = { role: "user" | "assistant"; text: string; photos?: string[] };
type Ask = { question: string; options: string[]; datePicker: boolean };
const GREETING = "Tell me about the job: the customer's name and email, the work, the price, and when you start. Talk or type, all in one go. I'll put the estimate together.";

export default function EstimateApp({ businessName, taxRate, admin, start = "chat" }: { businessName: string; taxRate: number; admin: boolean; start?: "chat" | "list" }) {
  const [view, setView] = useState<"chat" | "list">(start);
  const [recent, setRecent] = useState<RecentItem[] | null>(null);
  const [estimateId, setEstimateId] = useState<string | null>(null);
  const visitRef = useRef<string | null>(null); // the visit this estimate was started from, if any
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "assistant", text: GREETING }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [pendingPhotos, setPendingPhotos] = useState(0);
  const [review, setReview] = useState<{ estimate: Estimate; computed: PricingResult } | null>(null);
  const [status, setStatus] = useState<StatusData | null>(null);
  const [changing, setChanging] = useState(false);
  const [showEstimate, setShowEstimate] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [clover, setClover] = useState<"on" | "off" | "unknown">("unknown");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const mic = useDictation(setInput);

  useEffect(() => { if (view === "chat") bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, review, status, ask, view]);

  // Clover connection pill in the top bar.
  useEffect(() => {
    const check = async () => {
      const r = await fetch("/api/clover-login", { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const j = await r.json();
      setClover(cloverHealth(j).state);
    };
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, []);

  // Any button on the status card (Mark paid, Undo, Mark accepted…) asks for a fresh copy right away,
  // so the bottom buttons never act on a stale screen.
  useEffect(() => {
    if (!estimateId) return;
    const refresh = async () => {
      const r = await fetch(`/api/estimates/${estimateId}`, { cache: "no-store" });
      if (r.ok) setStatus(await r.json());
    };
    window.addEventListener("estimate-changed", refresh);
    return () => window.removeEventListener("estimate-changed", refresh);
  }, [estimateId]);

  // Follow the worker after approval; after sending, keep an eye on acceptance and invoices (slower).
  useEffect(() => {
    if (!estimateId || !status) return;
    const watching = status.status === "sent" && status.sentForReal &&
      (!status.acceptedAt || (status.invoices ?? []).some((i) => ["waiting", "approved", "sending", "sent"].includes(i.status)) ||
        ["to_book", "booking", "to_reschedule"].includes(status.install?.status ?? ""));
    if (!watching && ["sent", "failed"].includes(status.status)) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/estimates/${estimateId}`, { cache: "no-store" });
      if (r.ok) setStatus(await r.json());
    }, watching ? 8000 : 3000);
    return () => clearInterval(t);
  }, [estimateId, status]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const open = q.get("id");
    if (open) void openEstimate(open);
    else if (start === "list") void showList();
    // "Start estimate" from a visit: fill in who, where and what they told us, then the tech adds the rest.
    const visit = q.get("visit");
    if (visit) {
      visitRef.current = visit;
      history.replaceState(null, "", "/new");
      void (async () => {
        const r = await fetch("/api/bookings", { cache: "no-store" }).catch(() => null);
        const v = r?.ok ? ((await r.json()).bookings as Array<Record<string, string | null>>).find((b) => b.id === visit) : null;
        if (!v) return;
        const addr = `${v.street}${v.unit ? `, ${v.unit}` : ""}, ${v.city}, NJ ${v.zip}`;
        setInput(`Estimate for ${v.first_name} ${v.last_name}, ${v.phone}, ${v.email}, ${addr}. Project: ${v.project_type}. What they told us when booking: ${v.details}\n\nWhat I measured and want to quote: `);
        inputRef.current?.focus();
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function showList() {
    setView("list");
    history.replaceState(null, "", "/estimates");
    const r = await fetch("/api/estimates", { cache: "no-store" });
    if (r.status === 401) return location.reload();
    if (r.ok) setRecent((await r.json()).estimates);
  }

  async function openEstimate(id: string) {
    const r = await fetch(`/api/estimates/${id}`, { cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    setView("chat");
    history.replaceState(null, "", `/estimates?id=${id}`);
    setEstimateId(id);
    setPhotos(d.photos ?? []); setPendingPhotos(0);
    setAsk(null); setError(""); setInput(""); setChanging(false); setShowEstimate(false);
    const draft = ["drafting", "ready_for_review"].includes(d.status);
    // A draft reopens with its chat, so you pick up right where you left off.
    setMsgs(draft ? [{ role: "assistant", text: GREETING }, ...((d.chat ?? []) as { role: "user" | "assistant"; text: string }[])] : []);
    setReview(d.estimate && d.computed ? { estimate: d.estimate, computed: d.computed } : null);
    setStatus(draft ? null : d);
    if (draft && d.ask) setAsk(d.ask);
    rememberCurrent(id, businessName);
    // You left while the assistant was still answering: show that it's working and pick up its reply.
    const p = pendingSince(id);
    if (draft && p && (!d.updatedAt || new Date(d.updatedAt).getTime() < p - 1500)) waitForReply(id, p);
  }

  const PENDING = (id: string) => `fixro.pending.${id}`;
  function pendingSince(id: string): number | null {
    try { const v = Number(localStorage.getItem(PENDING(id))); return v && Date.now() - v < 120_000 ? v : null; } catch { return null; }
  }
  /** Poll until the reply you left behind is saved (the server keeps working after you leave), then show it. */
  function waitForReply(id: string, since: number) {
    setBusy(true);
    const t = setInterval(async () => {
      const r = await fetch(`/api/estimates/${id}`, { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? await r.json() : null;
      const done = d?.updatedAt && new Date(d.updatedAt).getTime() >= since - 1500;
      if (done || Date.now() - since > 120_000) {
        clearInterval(t);
        try { localStorage.removeItem(PENDING(id)); } catch { /* ignore */ }
        setBusy(false);
        if (done) await openEstimate(id);
        else setError("That last message didn't get an answer. Send it again.");
      }
    }, 3000);
  }

  async function ensureEstimate(): Promise<string> {
    if (estimateId) return estimateId;
    const r = await fetch("/api/estimates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ visitId: visitRef.current }) });
    visitRef.current = null;
    if (r.status === 401) { location.reload(); throw new Error("signed out"); }
    const { id } = await r.json();
    setEstimateId(id);
    rememberCurrent(id, businessName);
    return id;
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    const room = CLOVER_LIMITS.maxAttachments - photos.length;
    const list = Array.from(files).slice(0, room);
    if (files.length > room) setError(`Clover takes 3 photos max, so I kept ${room}.`);
    setBusy(true);
    try {
      const id = await ensureEstimate();
      for (const f of list) {
        const fd = new FormData();
        fd.set("estimateId", id);
        fd.set("file", await toCloverJpeg(f));
        const r = await fetch("/api/upload", { method: "POST", body: fd });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Upload failed");
        setPhotos((p) => [...p, j.url]);
        setPendingPhotos((n) => n + 1);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Photo upload failed");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function send(override?: string) {
    if (mic.listening) mic.stop();
    const text = (override ?? input).trim();
    if ((!text && !pendingPhotos) || busy) return;
    setBusy(true); setError("");
    const shownPhotos = photos.slice(photos.length - pendingPhotos);
    setMsgs((m) => [...m, { role: "user", text, photos: shownPhotos }]);
    if (override === undefined) setInput("");
    setAsk(null);
    try {
      const id = await ensureEstimate();
      try { localStorage.setItem(PENDING(id), String(Date.now())); } catch { /* ignore */ }
      const r = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ estimateId: id, message: text, photoCount: pendingPhotos }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Something went wrong");
      setPendingPhotos(0);
      if (j.reply) setMsgs((m) => [...m, { role: "assistant", text: j.reply }]);
      if (j.review) { setReview(j.review); setChanging(false); }
      setAsk(j.ask ?? null);
      try { localStorage.removeItem(PENDING(id)); } catch { /* ignore */ }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!estimateId) return;
    setBusy(true); setError("");
    const r = await fetch(`/api/estimates/${estimateId}/approve`, { method: "POST" });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) return setError(j.error ?? "Could not approve");
    const d = await fetch(`/api/estimates/${estimateId}`, { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    setStatus(d ?? { status: "approved", error: null, cloverEstimateNumber: null, screenshots: [] });
  }

  async function retry() {
    if (!estimateId) return;
    const r = await fetch(`/api/estimates/${estimateId}/retry`, { method: "POST" });
    if (r.ok) setStatus((s) => (s ? { ...s, status: "approved", error: null } : s));
  }

  function startOver() {
    setView("chat");
    history.replaceState(null, "", "/new");
    setEstimateId(null); setMsgs([{ role: "assistant", text: GREETING }]); setPhotos([]);
    setPendingPhotos(0); setReview(null); setStatus(null); setInput(""); setError(""); setAsk(null);
    setChanging(false); setShowEstimate(false);
  }

  function startChange(what?: string) {
    setChanging(true);
    if (what) setInput(`Change the ${what.toLowerCase()}: `);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  // ---------- screens ----------
  if (view === "list")
    return (
      <Shell>
        <TopBar title="Estimates" business={<StoreSwitcher name={businessName} admin={admin} />} />
        <div className="flex-1 overflow-y-auto"><EstimateList items={recent} onOpen={openEstimate} /></div>
        <BottomNav active="list" onNew={startOver} onList={showList} store={businessName} />
      </Shell>
    );

  const hasStatus = !!status && !!estimateId;
  const title = hasStatus
    ? (status!.cloverEstimateNumber ? `Estimate #${status!.cloverEstimateNumber}` : "Estimate")
    : review ? "Review estimate" : "New estimate";
  const showInput = !hasStatus && (!review || changing);
  const actionKey = status ? `${status.status}-${nextInvoice(status)?.kind ?? ""}-${nextInvoice(status)?.status ?? ""}` : "";
  const statusActions = hasStatus && (status!.status === "failed" || nextInvoice(status!));
  const canSend = !!input.trim() || pendingPhotos > 0;

  return (
    <Shell>
      <TopBar title={title} business={<StoreSwitcher name={businessName} admin={admin} />}
        onBack={hasStatus || review ? () => (hasStatus ? showList() : startOver()) : undefined}
        right={!hasStatus && !review ? <ConnectionPill state={clover} /> : undefined} />

      <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-[18px]">
        {hasStatus ? (
          <>
            <StatusSummary data={status!} />
            <StatusBody id={estimateId!} data={status!} />
            {review && (
              <>
                <button onClick={() => setShowEstimate((v) => !v)} aria-expanded={showEstimate}
                  className="self-start text-sm font-semibold text-brand underline">{showEstimate ? "Hide the estimate" : "View the estimate"}</button>
                {showEstimate && <ReviewCard estimate={review.estimate} computed={review.computed} photos={photos} businessName={businessName} taxRate={taxRate} readOnly />}
              </>
            )}
          </>
        ) : (
          <>
            {msgs.length <= 1 && !review && (
              <div className="flex flex-col gap-3 rounded-[24px] bg-white p-4 shadow-[0_1px_2px_rgba(20,24,27,.05)]">
                <p className="text-[17px] font-bold leading-tight">Make a new estimate</p>
                <ol className="flex flex-col gap-2 text-[14px] text-muted">
                  <li className="flex gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[12px] font-bold text-brand">1</span><span><b className="text-ink">Describe the job.</b> Customer name, email, address, the work, the price, and the start date. Type it or tap the mic.</span></li>
                  <li className="flex gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[12px] font-bold text-brand">2</span><span><b className="text-ink">Check the estimate.</b> I build it and you review every line.</span></li>
                  <li className="flex gap-2.5"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[12px] font-bold text-brand">3</span><span><b className="text-ink">Send it.</b> Nothing goes to the customer until you tap approve.</span></li>
                </ol>
                <button type="button" onClick={() => { setInput("Jane Smith, jane@email.com, 12 Main St Elizabeth NJ. Replace a shower door, $950, start next Monday."); setTimeout(() => inputRef.current?.focus(), 30); }}
                  className="self-start rounded-full bg-[#F1F3F6] px-3.5 py-2 text-[13px] font-semibold">Show me an example</button>
              </div>
            )}
            {msgs.map((m, i) => (msgs.length <= 1 && !review && i === 0) ? null : (
              <div key={i} className={m.role === "user"
                ? "max-w-[85%] self-end whitespace-pre-wrap rounded-[20px_20px_6px_20px] bg-ink px-4 py-3 text-[15px] leading-relaxed text-white"
                : "max-w-[88%] self-start whitespace-pre-wrap rounded-[20px_20px_20px_6px] bg-white px-4 py-3 text-[15px] leading-relaxed shadow-[0_1px_2px_rgba(20,24,27,.06)]"}>
                {m.photos && m.photos.length > 0 && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <div className="mb-2 flex gap-1.5">{m.photos.map((p) => <img key={p} src={p} alt="Job photo" className="h-14 w-14 rounded-lg object-cover" />)}</div>
                )}
                {m.text}
              </div>
            ))}
            {ask && !busy && (ask.options.length > 0 || ask.datePicker) && (
              <div className="flex flex-wrap gap-2 self-start">
                {ask.options.map((o) => (
                  <button key={o} onClick={() => send(o)}
                    className="h-10 rounded-full border border-edge bg-white px-3.5 text-sm font-medium">{o}</button>
                ))}
                {ask.datePicker && (
                  <label className="relative flex h-10 items-center rounded-full border-2 border-brand bg-brand-soft px-3.5 text-sm font-semibold text-brand-dark">
                    Pick a date
                    <input type="date" aria-label="Pick a date" className="absolute inset-0 opacity-0"
                      onChange={(e) => { if (e.target.value) send(new Date(`${e.target.value}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })); }} />
                  </label>
                )}
              </div>
            )}
            {busy && <p className="self-start text-sm text-muted">Working on it…</p>}
            {review && <ReviewCard estimate={review.estimate} computed={review.computed} photos={photos} businessName={businessName} taxRate={taxRate} />}
          </>
        )}
        {error && <p className="text-sm font-medium text-bad">{error}</p>}
        <div ref={bottomRef} />
      </div>

      {/* Bottom action area */}
      {hasStatus && statusActions && (
        <div className="rounded-t-[24px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-6px_20px_rgba(20,24,27,.06)]">
          <StatusActions key={actionKey} id={estimateId!} data={status!} onRetry={retry} />
        </div>
      )}
      {!hasStatus && review && !changing && (
        <div className="flex flex-col gap-2.5 rounded-t-[24px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-6px_20px_rgba(20,24,27,.06)]">
          <button onClick={approve} disabled={busy} className={btnPrimary}>{busy ? "Working…" : `Approve and ${review.estimate.delivery === "both" ? "send by email and text" : review.estimate.delivery === "sms" ? "text it" : "email it"}`}</button>
          <button onClick={() => startChange()} disabled={busy} className={btnSecondary}>Change something</button>
        </div>
      )}
      {showInput && (
        <div className="flex flex-col gap-2 rounded-t-[24px] bg-white px-4 pb-3 pt-3.5 shadow-[0_-6px_20px_rgba(20,24,27,.06)]">
          {changing && (
            <div className="flex items-center gap-2 overflow-x-auto">
              {CHANGE_CHOICES.map((w) => (
                <button key={w} onClick={() => startChange(w)} className="h-9 shrink-0 rounded-full border border-edge bg-white px-3 text-[13px] font-medium">{w}</button>
              ))}
              <button onClick={() => { setChanging(false); setInput(""); }} className="ml-auto h-9 shrink-0 px-2 text-[13px] font-semibold text-muted underline">Cancel</button>
            </div>
          )}
          {pendingPhotos > 0 && <p className="text-xs text-muted">{pendingPhotos} photo{pendingPhotos > 1 ? "s" : ""} ready to send</p>}
          {mic.problem && <p className="text-xs text-bad">{mic.problem}</p>}
          {mic.trail.length > 0 && <pre className="max-h-32 overflow-auto rounded-lg bg-line/40 p-2 text-[10px] leading-tight">{mic.trail.join("\n")}</pre>}
          <div className="flex items-end gap-2.5">
            <button onClick={() => fileRef.current?.click()} disabled={busy || photos.length >= CLOVER_LIMITS.maxAttachments}
              aria-label="Add a photo" className="flex h-[52px] w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F1F3F6] disabled:opacity-40">
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
            </button>
            <input ref={fileRef} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
            <label htmlFor="msg" className="sr-only">Message</label>
            <textarea id="msg" ref={inputRef} value={input} onChange={(e) => { setInput(e.target.value); e.currentTarget.style.height = "auto"; e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 160)}px`; }} rows={1}
              placeholder={mic.listening ? "Listening… tap the red button to stop" : changing ? "Tell me what to change" : mic.supported ? "Describe the job, or tap the mic" : "Describe the job"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="max-h-40 min-h-[52px] min-w-0 flex-1 resize-none overflow-y-auto rounded-2xl border-0 bg-[#F1F3F6] px-3.5 py-3 text-base outline-none focus:ring-2 focus:ring-brand" />
            {mic.supported && (
              <button onClick={() => (mic.listening ? mic.stop() : mic.start(input))} disabled={busy}
                aria-label={mic.listening ? "Stop listening" : "Talk"} aria-pressed={mic.listening}
                className={`flex shrink-0 items-center justify-center rounded-full disabled:opacity-50 ${
                  mic.listening ? "ce-recording h-[52px] w-[52px] bg-bad"
                  : canSend ? "h-11 w-11 border border-edge bg-white text-brand" : "h-[52px] w-[52px] bg-brand text-white"}`}>
                {mic.listening
                  ? <span aria-hidden="true" className="h-4 w-4 rounded-[3px] bg-white" />
                  : <svg aria-hidden="true" width={canSend ? 20 : 24} height={canSend ? 20 : 24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
              </button>
            )}
            {(!mic.supported || (canSend && !mic.listening)) && (
              <button onClick={() => send()} disabled={busy || !canSend} aria-label="Send"
                className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-brand disabled:opacity-40">
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" /></svg>
              </button>
            )}
          </div>
        </div>
      )}
      <BottomNav active={hasStatus ? "list" : "new"} onNew={startOver} onList={showList} store={estimateId ? undefined : businessName} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex h-dvh max-w-md flex-col bg-paper">{children}</main>;
}

