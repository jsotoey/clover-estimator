"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { calendarLinks, checkBookingRequest, icsNote, visitIcs, type DaySlots } from "@ce/core";
import ChatBooker, { type ChatAnswers } from "./ChatBooker";
import { toCloverJpeg } from "@/lib/photos";
import { SiteFooter, SiteTopBar, type FrameInfo } from "@/app/components/SiteFrame";

interface Info { name: string; service: string; hours?: string[]; phone: string | null; changeHours?: number; website?: string | null; minutes: number; projectTypes: string[]; days: DaySlots[] }
interface Done { manageUrl?: string; id: string; date: string; time: string; minutes: number; emailed: boolean; start: string }
interface Photo { file: File; url: string }

const f0 = { projectType: "", details: "", street: "", unit: "", city: "", zip: "", firstName: "", lastName: "", phone: "", email: "", company: "" };
const dayFmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

const Check = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

function Step({ n, title, hint, done, glass, children }: { n: number; title: string; hint?: string; done: boolean; glass?: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`step-${n}`}
      className={`rounded-[20px] border bg-white p-5 shadow-[0_1px_2px_rgba(16,24,20,0.04)] transition-colors sm:p-6 ${done ? (glass ? "border-ink/40" : "border-[color-mix(in_srgb,var(--accent)_35%,white)]") : "border-line"}`}>
      <div className="mb-4 flex items-center gap-3">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors ${done ? (glass ? "bg-ink text-white" : "bg-[var(--accent)] text-white") : (glass ? "bg-ink/10 text-ink" : "bg-[color-mix(in_srgb,var(--accent)_12%,white)] text-[var(--accent)]")}`}>
          {done ? <Check size={16} /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`step-${n}`} className="font-display text-lg font-bold leading-tight sm:text-xl">{title}</h2>
          {hint && <p className="text-sm text-muted">{hint}</p>}
        </div>
        {done && <span className={`hidden text-xs font-semibold sm:inline ${glass ? "text-ink" : "text-[var(--accent)]"}`}>Done</span>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children, optional }: { label: string; children: React.ReactNode; optional?: boolean }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}{optional && <span className="font-normal text-muted"> (optional)</span>}</span>
      {children}
    </label>
  );
}

export default function BookingForm({ slug, name, service, accent, tagline, theme = "default", returning = false }: { slug: string; name: string; service: string; accent: string; tagline: string | null; theme?: "default" | "glass" | "fixro"; returning?: boolean }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [f, setF] = useState<typeof f0>({ projectType: "", details: "", street: "", unit: "", city: "", zip: "", firstName: "", lastName: "", phone: "", email: "", company: "" });
  const [propType, setPropType] = useState("");
  const [day, setDay] = useState("");
  const [start, setStart] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  type Back = { firstName: string; lastName: string; addresses: { street: string; unit: string; city: string; zip: string }[] };
  const [addrQ, setAddrQ] = useState("");
  const [sugs, setSugs] = useState<{ id: string; text: string }[]>([]);
  const [manual, setManual] = useState(false);
  const [picking, setPicking] = useState(false);
  const typeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** One line: suggestions appear as they type; tapping one fills street, town and ZIP and shows it to confirm. */
  function typeAddress(v: string) {
    setAddrQ(v); setErr("");
    setF((x) => ({ ...x, street: "", city: "", zip: "" }));
    if (typeTimer.current) clearTimeout(typeTimer.current);
    if (v.trim().length < 3) { setSugs([]); return; }
    typeTimer.current = setTimeout(async () => {
      try {
        const j = await (await fetch(`/api/address/lookup?suggest=${encodeURIComponent(v)}`, { cache: "no-store" })).json();
        if (!j.ok) { setSugs([]); setManual(true); return; } // suggestions unavailable: fall back to the plain fields
        setSugs(j.suggestions ?? []);
      } catch { setSugs([]); }
    }, 250);
  }
  async function pickSuggestion(sg: { id: string; text: string }) {
    setPicking(true); setSugs([]);
    try {
      const j = await (await fetch(`/api/address/lookup?place_id=${encodeURIComponent(sg.id)}`, { cache: "no-store" })).json();
      if (j.found) { setF((x) => ({ ...x, street: j.street, city: j.city, zip: j.zip })); setAddrQ(`${j.street}, ${j.city}, ${j.state} ${j.zip}`); }
      else { setAddrQ(sg.text); setManual(true); }
    } catch { setAddrQ(sg.text); setManual(true); } finally { setPicking(false); }
  }
  const [hint, setHint] = useState("");
  const [phase, setPhase] = useState<"idle" | "sent" | "verified">("idle");
  const [code, setCode] = useState("");
  const [grant, setGrant] = useState("");
  const [opts, setOpts] = useState<{ id: string; label: string }[]>([]);
  const [backMsg, setBackMsg] = useState("");
  const phone10 = digits(f.phone).replace(/^1(?=\d{10}$)/, "");
  /** Known number typed in the contact step: offer to email a code to the address on file (nothing is shown before that). */
  useEffect(() => {
    setHint(""); setPhase("idle"); setCode(""); setGrant(""); setOpts([]); setBackMsg("");
    if (!returning || phone10.length !== 10) return;
    let live = true;
    fetch(`/api/book/${slug}/returning?phone=${phone10}`, { cache: "no-store" }).then((r) => r.json())
      .then((j) => { if (live && j.found) setHint(j.hint); }).catch(() => {});
    return () => { live = false; };
  }, [phone10, returning, slug]);
  const post = (body: object) => fetch(`/api/book/${slug}/returning`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: phone10, ...body }) }).then((r) => r.json());
  async function sendCode() {
    try {
      const j = await post({ action: "send" });
      if (j.sent) { setPhase("sent"); setBackMsg(`We emailed a 6-digit code to ${j.hint}.`); }
      else if (j.wait) { setPhase("sent"); setBackMsg("A code was just sent. Check your email, or try again in a minute."); }
      else setBackMsg("Couldn't send a code. You can fill in your details here instead.");
    } catch { setBackMsg("Couldn't send a code. You can fill in your details here instead."); }
  }
  async function checkCode() {
    try {
      const j = await post({ action: "verify", code });
      if (j.ok) { setGrant(j.grant); setOpts(j.options); setPhase("verified"); setCode(""); setBackMsg(""); }
      else setBackMsg(j.expired ? "That code expired. Ask for a new one." : "That code didn't match. Try again.");
    } catch { setBackMsg("Couldn't check the code. Try again."); }
  }
  async function useAddress(id: string) {
    try {
      const j = await post({ id, grant });
      if (!j.found) { setBackMsg("Couldn't load that one. Add the address in the address step."); return; }
      setF((x) => ({ ...x, street: j.street, unit: j.unit, city: j.city, zip: j.zip, firstName: x.firstName || j.firstName, lastName: x.lastName || j.lastName, email: x.email || j.email }));
      setAddrQ(`${j.street}, ${j.city} ${j.zip}`); setManual(false); setHint(""); setPhase("idle"); setBackMsg("Details filled in. Change anything in the steps below.");
    } catch { setBackMsg("Couldn't load that one. Add the address in the address step."); }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setErr(""); };
  const serviceName = service.toLowerCase().replace(/&/g, "and");

  async function load() {
    try {
      const r = await fetch(`/api/book/${slug}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setInfo(j);
      setDay((d) => d || j.days.find((x: DaySlots) => x.slots.length)?.date || "");
    } catch (e) {
      setLoadErr(e instanceof Error && e.message ? e.message : "Couldn't load open times. Refresh to try again.");
    }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedDay = useMemo(() => info?.days.find((d) => d.date === day), [info, day]);
  /** Month-style grid: whole weeks around the bookable days; days outside the window stay blank. */
  const { calCells, calTitle } = useMemo(() => {
    const all = info?.days ?? [];
    let end = all.length; while (end > 0 && !all[end - 1].slots.length) end--; // no trailing closed days
    const days = all.slice(0, end);
    if (!days.length) return { calCells: [] as { date: string; inRange: boolean; open: boolean; first: boolean }[], calTitle: "" };
    const byDate = new Map(days.map((d) => [d.date, d]));
    const toD = (s: string) => new Date(`${s}T12:00:00Z`);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const first = toD(days[0].date), last = toD(days[days.length - 1].date);
    const from = new Date(first); from.setUTCDate(from.getUTCDate() - from.getUTCDay());
    const to = new Date(last); to.setUTCDate(to.getUTCDate() + (6 - to.getUTCDay()));
    const cells: { date: string; inRange: boolean; open: boolean; first: boolean }[] = [];
    for (let d = new Date(from); d <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      const s = iso(d), hit = byDate.get(s);
      cells.push({ date: s, inRange: !!hit, open: !!hit && hit.slots.length > 0, first: !!hit && (s === days[0].date || d.getUTCDate() === 1) });
    }
    const m1 = dayFmt(days[0].date, { month: "long" }), m2 = dayFmt(days[days.length - 1].date, { month: "long" });
    return { calCells: cells, calTitle: m1 === m2 ? m1 : `${m1} – ${m2}` };
  }, [info]);
  const startLabel = info?.days.flatMap((d) => d.slots).find((s) => s.start === start)?.label;
  const startDay = info?.days.find((d) => d.slots.some((s) => s.start === start))?.date;

  // What's finished, for the checkmarks and the summary.
  const doneProject = !!f.projectType && f.details.trim().length >= 5;
  /** When the street is typed and town or ZIP is empty, fill them in from the map and fix the street's spelling. */
  async function finishAddress() {
    const street = f.street.trim();
    if (street.length < 5 || (f.city.trim() && /^\d{5}$/.test(f.zip.trim()))) return;
    try {
      const r = await fetch(`/api/address/lookup?q=${encodeURIComponent([street, f.city.trim(), f.zip.trim()].filter(Boolean).join(", "))}`);
      const j = (await r.json()) as { found?: boolean; street?: string; city?: string; zip?: string; exact?: boolean };
      // A loose match (no house number) could be the wrong town: only trust it when it is exact, or when they typed just a ZIP.
      if (!j.found || (!j.exact && j.street)) return;
      setF((x) => ({ ...x, street: j.exact && j.street ? j.street : x.street, city: x.city.trim() || j.city || "", zip: /^\d{5}$/.test(x.zip.trim()) ? x.zip : j.zip || "" }));
    } catch { /* typing it by hand still works */ }
  }
  const doneAddress = f.street.trim().length >= 4 && f.city.trim().length >= 2 && /^\d{5}$/.test(f.zip.trim()) && !!propType;
  const doneTime = !!start;
  const doneContact = !!f.firstName.trim() && !!f.lastName.trim() && digits(f.phone).length === 10 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim());
  const steps = [
    { label: "Contact", done: doneContact, value: doneContact ? `${f.firstName.trim()} ${f.lastName.trim()}` : null, todo: "Add your name, phone and email" },
    { label: "Address", done: doneAddress, value: doneAddress ? `${f.street.trim()}${f.unit.trim() ? `, ${f.unit.trim()}` : ""}, ${f.city.trim()}` : null, todo: "Add the job address and property type" },
    { label: "Project", done: doneProject, value: f.projectType || null, todo: f.projectType ? "Add a few words about the job" : "Pick the project" },
    { label: "Time", done: doneTime, value: startLabel && startDay ? `${dayFmt(startDay, { weekday: "short", month: "short", day: "numeric" })} at ${startLabel}` : null, todo: "Pick a day and time" },
  ];
  const left = steps.filter((s) => !s.done).length;
  const ready = left === 0;

  async function addPhotos(list: FileList | null) {
    if (!list) return;
    setErr("");
    for (const file of Array.from(list).slice(0, 3 - photos.length)) {
      try {
        const jpg = await toCloverJpeg(file);
        setPhotos((p) => [...p, { file: jpg, url: URL.createObjectURL(jpg) }].slice(0, 3));
      } catch {
        setErr("One photo couldn't be read. Try a different one.");
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  const [formOpen, setFormOpen] = useState(false);
  const submit = () => send(f, propType, start, photos).then((e) => { if (e) setErr(e); });
  /** The chat books through the same call as the form; it gets the error text back to say in the chat. */
  const chatBook = (c: ChatAnswers) => {
    const nf = { ...f, firstName: c.firstName, lastName: c.lastName, phone: c.phone, email: c.email, street: c.street, unit: c.unit, city: c.city, zip: c.zip, projectType: c.projectType, details: c.details };
    setF(nf); setPropType(c.propType); setStart(c.start);
    return send(nf, c.propType, c.start, []);
  };
  /** Returns an error message, or null when the visit was booked. */
  async function send(f: typeof f0, propType: string, start: string, photos: Photo[]): Promise<string | null> {
    if (!propType) return "Tell us if the property is residential or commercial.";
    const req = { ...f, details: `Property: ${propType}. ${f.details}`, start };
    const problems = checkBookingRequest(req);
    if (problems.length) return problems[0];
    setBusy(true); setErr("");
    const body = new FormData();
    for (const [k, v] of Object.entries(req)) body.append(k, v);
    body.append("consent", "yes"); // shown next to the Book button: agreeing is part of booking
    for (const p of photos) body.append("photos", p.file, p.file.name);
    try {
      const r = await fetch(`/api/book/${slug}`, { method: "POST", body });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 409) { setStart(""); load(); }
        return j.error || "Something went wrong. Please try again.";
      }
      setDone({ manageUrl: j.manageUrl, id: j.id ?? "visit", date: j.date, time: j.time, minutes: j.minutes, emailed: !!j.emailed, start });
      window.scrollTo({ top: 0 });
      return null;
    } catch {
      return "Couldn't reach us. Check your connection and try again.";
    } finally {
      setBusy(false);
    }
  }

  function calendarFile() {
    if (!done) return;
    const ics = visitIcs({ id: done.id, startIso: done.start, minutes: done.minutes, storeName: name,
      address: `${f.street}${f.unit ? `, ${f.unit}` : ""}, ${f.city} ${f.zip}`, phone: info?.phone ?? null, manageUrl: done.manageUrl, websiteUrl: info?.website ?? null });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    a.download = "visit.ics";
    a.click();
  }

  // "glass" = the Leal Glass website look: Inter everywhere, cool white page, ink header with glass-blue light.
  const glass = theme === "glass";
  const fx = theme === "fixro";
  const style = (fx
    ? { "--accent": "#5839D0", "--color-paper": "#F2EFE9", "--color-line": "#DDD8CE", "--color-edge": "#D5D0C6", "--color-ink": "#1C1B22", "--color-muted": "#6A6560", "--font-display": '"Inter Variable", system-ui, sans-serif' }
    : glass
    ? { "--accent": accent, "--color-paper": "#f5f8fb", "--color-line": "#e7ecf2", "--color-edge": "#d3dbe4", "--color-ink": "#080b10", "--color-muted": "#586372", "--font-display": '"Inter Variable", system-ui, sans-serif' }
    : { "--accent": accent }) as unknown as React.CSSProperties;
  const input = "h-12 w-full rounded-xl border border-edge bg-white px-3.5 text-base outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_15%,transparent)]";

  /** Selected chip: black on the Leal glass look, the store accent everywhere else. */
  const sel = glass ? "border-ink bg-ink text-white" : "border-[var(--accent)] bg-[var(--accent)] text-white";
  const frame: FrameInfo = { name, accent, glass, phone: info?.phone ?? null, website: info?.website ?? null, hours: info?.hours ?? [] };
  const header = fx ? (
    <header className="bg-paper">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 pt-5 sm:px-0 sm:pt-7">
        <span className="flex items-center gap-2.5 rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_6px_20px_rgba(28,27,34,0.08)]">
          <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[#5839D0] text-[15px] font-extrabold text-white">{name.trim()[0]?.toUpperCase()}</span>
          <span className="text-[15px] font-bold tracking-tight">{name}</span>
        </span>
        {info?.phone && <a href={`tel:${digits(info.phone)}`} className="rounded-full bg-[#5839D0] px-4 py-2.5 text-sm font-bold text-white">{info.phone}</a>}
      </div>
      <div className="mx-auto max-w-2xl px-4 pb-2 pt-9 text-center sm:px-0 sm:pt-12">
        <h1 className="font-display text-[38px] font-bold leading-[1.05] tracking-tight sm:text-[52px]">{done ? "You're all set." : `Book your ${serviceName}.`}</h1>
        {!done && <p className="mt-3 text-lg text-muted sm:text-xl">Meet Peter. He'll get you on the calendar.</p>}
        {!done && (
          <ul className="mt-5 flex flex-wrap justify-center gap-2 text-sm font-semibold">
            {["Free", `About ${info?.minutes ?? 30} minutes`, "We come to you", "No deposit"].map((t) => (
              <li key={t} className="flex items-center gap-1.5 rounded-full bg-[#EAE6F8] px-3.5 py-1.5 text-[#5839D0]"><Check />{t}</li>
            ))}
          </ul>
        )}
      </div>
    </header>
  ) : (
    <header className={`relative overflow-hidden text-white ${glass ? "bg-[#080b10]" : "bg-[var(--accent)]"}`}>
      <div className={`absolute inset-0 ${glass ? "bg-[radial-gradient(90%_140%_at_100%_0%,rgba(46,155,214,0.45),transparent_60%)]" : "bg-[radial-gradient(120%_120%_at_100%_0%,rgba(255,255,255,0.18),transparent_55%)]"}`} aria-hidden="true" />
      <div className="relative"><SiteTopBar info={frame} /></div>
      <div className="relative mx-auto max-w-5xl px-5 pb-8 pt-6 sm:px-8 sm:pb-10 sm:pt-8">
        <p className="text-sm font-semibold tracking-wide text-white/80">{name}{tagline ? ` · ${tagline}` : ""}</p>
        <h1 className="mt-1 font-display text-[30px] font-bold leading-[1.1] sm:text-[40px]">
          {done ? "You're all set" : `Book your ${serviceName}`}
        </h1>
        {!done && (
          <ul className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
            {["Free", `About ${info?.minutes ?? 30} minutes`, "We come to you", "No deposit"].map((t) => (
              <li key={t} className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 backdrop-blur"><Check />{t}</li>
            ))}
          </ul>
        )}
      </div>
    </header>
  );

  if (done) {
    const when = `${dayFmt(done.date, { weekday: "long", month: "long", day: "numeric" })} at ${done.time}`;
    return (
      <main style={style} className="min-h-dvh bg-paper">
        {header}
        <div className="mx-auto -mt-6 max-w-xl px-4 pb-16">
          <div className="rounded-[24px] border border-line bg-white p-6 text-center shadow-[0_8px_30px_rgba(16,24,20,0.08)] sm:p-8">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--accent)_12%,white)] text-[var(--accent)]"><Check size={32} /></div>
            <h2 className="mt-4 font-display text-2xl font-bold">Your visit is booked</h2>
            <p className="mt-2 text-xl font-semibold">{when}</p>
            <p className="mt-1 text-muted">{[f.street, f.unit, f.city].filter(Boolean).join(", ")}</p>
            <div className="mt-6">
              <p className="text-sm font-bold">Add it to your calendar</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(() => {
                  const address = `${f.street}${f.unit ? `, ${f.unit}` : ""}, ${f.city} ${f.zip}`;
                  const links = calendarLinks({ startIso: done.start, minutes: done.minutes, title: `${name}: free measure`, address,
                    details: `${icsNote({ storeName: name, phone: info?.phone ?? null, manageUrl: done.manageUrl, websiteUrl: info?.website ?? null, changeHours: info?.changeHours })}\nProject: ${f.projectType}` });
                  const cls = "flex h-12 items-center justify-center gap-2 rounded-xl border border-edge bg-white px-3 text-sm font-semibold transition hover:border-[var(--accent)]";
                  return (
                    <>
                      <a href={done.id !== "visit" ? `/api/visit/${done.id}` : "#"} onClick={(e) => { if (done.id === "visit") { e.preventDefault(); calendarFile(); } }} className={cls}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9s-1.9-.9-3.1-.8c-1.6 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.7 0 0-2.4-.9-2.4-3.7zM14.2 5.8c.6-.8 1.1-1.8 1-2.8-.9 0-2 .6-2.7 1.4-.6.7-1.1 1.7-1 2.7 1 .1 2-.5 2.7-1.3z" /></svg>
                        Apple
                      </a>
                      <a href={links.google} target="_blank" rel="noopener noreferrer" className={cls}>
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" fill="none" stroke="#4285F4" strokeWidth="2" /><path d="M3 9h18" stroke="#EA4335" strokeWidth="2" /><path d="M8 2v4M16 2v4" stroke="#34A853" strokeWidth="2" strokeLinecap="round" /></svg>
                        Google
                      </a>
                      <a href={links.outlook} target="_blank" rel="noopener noreferrer" className={cls}>
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="12" height="14" rx="2" fill="#0A64C2" /><ellipse cx="9" cy="12" rx="3" ry="3.6" fill="none" stroke="#fff" strokeWidth="1.8" /><path d="M15 8h6v9h-6" fill="none" stroke="#0A64C2" strokeWidth="1.8" /></svg>
                        Outlook
                      </a>
                      <a href={links.office365} target="_blank" rel="noopener noreferrer" className={cls}>Office 365</a>
                    </>
                  );
                })()}
              </div>
            </div>
            <div className="mt-6 rounded-2xl bg-paper p-4 text-left">
              <p className="text-sm font-bold">What happens next</p>
              <ol className="mt-2 flex flex-col gap-2 text-sm text-muted">
                <li>1. You&apos;ll get a confirmation{done.emailed ? ` at ${f.email}` : " by text and email"}.</li>
                <li>2. We come out, measure, and go over options with you.</li>
                <li>3. You get a written estimate. No cost, no pressure.</li>
              </ol>
            </div>
            <p className="mt-5 text-sm text-muted">
              Need to change it?{" "}
              {done.manageUrl && <><a className="font-semibold text-[var(--accent)] underline" href={done.manageUrl}>Cancel or reschedule online</a> up to {info?.changeHours ?? 24} hours before the visit. Within {info?.changeHours ?? 24} hours, </>}
              {info?.phone ? <>{done.manageUrl ? "call or text" : "Call or text"} <a className="font-semibold text-[var(--accent)] underline" href={`tel:${digits(info.phone)}`}>{info.phone}</a>.</> : `Contact ${name}.`}
            </p>
          </div>
        </div>
      {fx ? <p className="mt-10 pb-8 text-center text-xs text-muted">{name} · Powered by Fixro</p> : <SiteFooter info={frame} />}
      </main>
    );
  }

  const summary = (
    <div className={`rounded-[20px] border p-5 shadow-[0_1px_2px_rgba(16,24,20,0.04)] ${glass ? "border-ink bg-ink text-white" : "border-line bg-white"}`}>
      <p className="font-display text-lg font-bold">Your visit</p>
      <div className={`mt-3 h-1.5 overflow-hidden rounded-full ${glass ? "bg-white/15" : "bg-[color-mix(in_srgb,var(--accent)_12%,white)]"}`}>
        <div className={`h-full rounded-full transition-all duration-500 ${glass ? "bg-gradient-to-r from-[#2e9bd6] to-[#63d0ea]" : "bg-[var(--accent)]"}`} style={{ width: `${((4 - left) / 4) * 100}%` }} />
      </div>
      <p className={`mt-2 text-xs font-semibold ${glass ? "text-white/60" : "text-muted"}`}>{ready ? "Everything's filled in" : `${left} step${left > 1 ? "s" : ""} left`}</p>
      <ul className="mt-4 flex flex-col gap-3">
        {steps.map((s) => (
          <li key={s.label} className="flex gap-3">
            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${s.done ? (glass ? "bg-[#63d0ea] text-ink" : "bg-[var(--accent)] text-white") : (glass ? "border-2 border-white/30" : "border-2 border-edge")}`}>{s.done && <Check size={12} />}</span>
            <span className="min-w-0">
              <span className={`block text-xs font-bold uppercase tracking-wide ${glass ? "text-white/60" : "text-muted"}`}>{s.label}</span>
              <span className={`block truncate text-sm ${s.done || s.value ? (glass ? "font-semibold text-white" : "font-semibold text-ink") : (glass ? "text-white/60" : "text-muted")}`}>{s.value ?? s.todo}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );

  const bookButton = (
    <button type="button" onClick={submit} disabled={busy || !info}
      className={`flex h-[54px] w-full items-center justify-center rounded-2xl px-4 text-base font-semibold transition ${ready ? (glass ? "bg-gradient-to-r from-[#2e9bd6] to-[#63d0ea] text-[#06121c] shadow-[0_6px_20px_rgba(46,155,214,0.35)]" : "bg-[var(--accent)] text-white shadow-[0_6px_20px_color-mix(in_srgb,var(--accent)_35%,transparent)]") : "bg-[#E4E1D8] text-muted"} disabled:opacity-60`}>
      {busy ? "Booking…" : ready && startLabel && startDay ? `Book ${dayFmt(startDay, { weekday: "short", month: "short", day: "numeric" })} at ${startLabel}` : ready ? "Book my visit" : `Book my visit · ${left} step${left > 1 ? "s" : ""} left`}
    </button>
  );
  const consent = <p className="text-center text-xs leading-snug text-muted">By booking, you agree to get texts and emails from {name} about this appointment. Msg &amp; data rates may apply.</p>;
  const errorBox = err && <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2.5 text-sm text-bad">{err}</p>;

  return (
    <main style={style} className="min-h-dvh bg-paper pb-44 lg:pb-16">
      {header}
      <div className={`mx-auto grid gap-5 px-4 pt-5 sm:px-8 sm:pt-8 lg:gap-8 ${formOpen ? "max-w-5xl lg:grid-cols-[1fr_340px]" : "max-w-2xl"}`}>
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          {loadErr && <p className="rounded-xl bg-bad-soft p-3 text-sm text-bad">{loadErr}</p>}
          {info && (
            <ChatBooker storeName={name} service={service} projectTypes={info.projectTypes} days={info.days} minutes={info.minutes} onBook={chatBook}
              onForm={() => { setFormOpen(true); setTimeout(() => document.getElementById("booking-form")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }} />
          )}
          {info && !formOpen && (
            <button type="button" onClick={() => setFormOpen(true)} className="flex items-center justify-between rounded-2xl border border-line bg-white px-5 py-4 text-left text-base font-semibold" aria-expanded="false">
              Prefer a form? Fill in your details yourself<span aria-hidden="true">▾</span>
            </button>
          )}
          <div id="booking-form" className={`flex min-w-0 flex-col gap-4 sm:gap-5 ${info && !formOpen ? "hidden" : ""}`}>

          <Step glass={glass} n={1} title="Who are we visiting?" hint="Your name and phone first, so we can confirm and reach you." done={doneContact}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="First name"><input className={input} autoComplete="given-name" value={f.firstName} onChange={set("firstName")} /></Field>
              <Field label="Last name"><input className={input} autoComplete="family-name" value={f.lastName} onChange={set("lastName")} /></Field>
              <Field label="Mobile phone"><input className={input} type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="(908) 555-0123" /></Field>
              <Field label="Email"><input className={input} type="email" autoComplete="email" value={f.email} onChange={set("email")} placeholder="you@email.com" /></Field>
            </div>
            {hint && phase === "idle" && (
              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-edge bg-white/70 p-3" role="group" aria-label="Returning customer">
                <p className="text-sm font-semibold">Welcome back? We can fill in your details.</p>
                <p className="text-sm text-muted">We'll email a 6-digit code to {hint} so only you can use it.</p>
                <button type="button" onClick={sendCode} className="rounded-xl bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-white">Email me a code</button>
                <button type="button" onClick={() => setHint("")} className="rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--accent)]">No thanks, I'll type it</button>
              </div>
            )}
            {phase === "sent" && (
              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-edge bg-white/70 p-3" role="group" aria-label="Enter your code">
                <input className={input} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="6-digit code" />
                <button type="button" disabled={code.length !== 6} onClick={checkCode} className="rounded-xl bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Confirm</button>
                <button type="button" onClick={sendCode} className="rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--accent)]">Send a new code</button>
              </div>
            )}
            {phase === "verified" && (
              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-edge bg-white/70 p-3" role="group" aria-label="Saved addresses">
                <p className="text-sm font-semibold">Thanks! Which address?</p>
                {opts.map((o) => (
                  <button key={o.id} type="button" onClick={() => useAddress(o.id)} className="rounded-xl border border-edge bg-white px-3 py-2 text-left text-sm font-medium">{o.label}</button>
                ))}
                <button type="button" onClick={() => { setPhase("idle"); setHint(""); setBackMsg("New address: add it in the address step."); }} className="rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--accent)]">A different address</button>
              </div>
            )}
            {backMsg && <p className="mt-2 text-sm text-muted" role="status">{backMsg}</p>}
            {/* Only bots fill this in. */}
            <input tabIndex={-1} aria-hidden="true" autoComplete="off" className="absolute -left-[9999px] h-0 w-0 opacity-0" name="company" value={f.company} onChange={set("company")} />
          </Step>

          <Step glass={glass} n={2} title="Where's the job?" done={doneAddress}>
            {!manual ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
                <div className="relative">
                  <Field label="Job address">
                    <input className={input} autoComplete="off" autoCorrect="off" value={addrQ} onChange={(e) => typeAddress(e.target.value)} placeholder="Start typing the address" aria-autocomplete="list" />
                  </Field>
                  {sugs.length > 0 && (
                    <ul className="absolute left-0 right-0 z-20 mt-1 overflow-hidden rounded-xl border border-edge bg-white shadow-lg" role="listbox">
                      {sugs.map((sg) => (
                        <li key={sg.id}><button type="button" role="option" aria-selected="false" onClick={() => pickSuggestion(sg)} className="block w-full px-3 py-2.5 text-left text-sm hover:bg-black/5">{sg.text}</button></li>
                      ))}
                    </ul>
                  )}
                  {picking && <p className="mt-1 text-sm text-muted">Checking address…</p>}
                  {doneAddress && !picking && <p className="mt-1 text-sm font-semibold text-[var(--accent)]" role="status">✓ Confirmed: {f.street}, {f.city} {f.zip}</p>}
                  <button type="button" onClick={() => setManual(true)} className="mt-1 text-sm text-muted underline">Can't find it? Enter it yourself</button>
                </div>
                <Field label="Apt or unit" optional><input className={input} autoComplete="address-line2" value={f.unit} onChange={set("unit")} placeholder="2B" /></Field>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
                <Field label="Street address"><input className={input} autoComplete="address-line1" value={f.street} onChange={set("street")} onBlur={finishAddress} placeholder="123 Main St" /></Field>
                <Field label="Apt or unit" optional><input className={input} autoComplete="address-line2" value={f.unit} onChange={set("unit")} placeholder="2B" /></Field>
                <Field label="Town"><input className={input} autoComplete="address-level2" value={f.city} onChange={set("city")} placeholder="Union" /></Field>
                <Field label="ZIP code"><input className={input} inputMode="numeric" maxLength={5} autoComplete="postal-code" value={f.zip} onChange={set("zip")} placeholder="07083" /></Field>
              </div>
            )}
            <div className="mt-4" role="radiogroup" aria-label="Property type">
              <p className="mb-2 text-sm font-semibold">Type of property</p>
              <div className="flex flex-wrap gap-2">
                {["Residential", "Commercial", "Other"].map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={propType === t} onClick={() => { setPropType(t); setErr(""); }}
                    className={`rounded-xl border px-4 py-2 text-sm font-medium ${propType === t ? sel : "border-edge bg-white"}`}>{t}</button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">Residential: a house or a home you own. Commercial: a business, store, office or apartment building. Other: anything else, and we&apos;ll sort it out.</p>
            </div>
          </Step>

          <Step glass={glass} n={3} title="What's the project?" done={doneProject}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Project type">
              {(info?.projectTypes ?? []).map((t) => {
                const on = f.projectType === t;
                return (
                  <button key={t} type="button" role="radio" aria-checked={on} onClick={() => { setF({ ...f, projectType: t }); setErr(""); }}
                    className={`min-h-12 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold leading-tight transition ${on ? (glass ? "border-ink bg-ink text-white" : "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,white)] text-[var(--accent)] ring-2 ring-[var(--accent)]") : "border-edge bg-white hover:border-[var(--accent)]"}`}>{t}</button>
                );
              })}
            </div>
            <div className="mt-4">
              <Field label="Tell us about it">
                <textarea rows={3} maxLength={1500} value={f.details} onChange={set("details")}
                  placeholder="Rough size, which room, the look you want, anything we should know before we come."
                  className="w-full rounded-xl border border-edge bg-white p-3.5 text-base outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_15%,transparent)]" />
              </Field>
            </div>
            <div className="mt-4">
              <p className="text-sm font-semibold">Photos <span className="font-normal text-muted">(optional, up to 3, helps us come prepared)</span></p>
              <div className="mt-2 flex flex-wrap gap-2">
                {photos.map((p, i) => (
                  <div key={p.url} className="relative h-20 w-20 overflow-hidden rounded-xl border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                    <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-ink/70 text-xs text-white">✕</button>
                  </div>
                ))}
                {photos.length < 3 && (
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-edge bg-white text-xs font-semibold text-muted transition hover:border-[var(--accent)] hover:text-[var(--accent)]">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                    Add photo
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
              </div>
            </div>
          </Step>

          <Step glass={glass} n={4} title="Pick a time" hint="Tap a day, then a time." done={doneTime}>
            {!info && !loadErr && <p className="text-sm text-muted">Loading open times…</p>}
            {info && (
              <>
                <div className="mx-auto max-w-md">
                  <p className="mb-2 text-center text-sm font-bold">{calTitle}</p>
                  <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-wide text-muted" aria-hidden="true">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((w) => <span key={w} className="py-1">{w}</span>)}
                  </div>
                  <div className="grid grid-cols-7 gap-1" role="radiogroup" aria-label="Day">
                    {calCells.map((c) => {
                      const on = c.date === day;
                      if (!c.inRange) return <span key={c.date} className="h-12" aria-hidden="true" />;
                      return (
                        <button key={c.date} type="button" role="radio" aria-checked={on} disabled={!c.open}
                          aria-label={dayFmt(c.date, { weekday: "long", month: "long", day: "numeric" })}
                          onClick={() => { setDay(c.date); setStart(""); }}
                          className={`flex h-12 flex-col items-center justify-center rounded-xl border text-base font-bold leading-none transition ${on ? sel : c.open ? "border-edge bg-white hover:border-ink" : "border-transparent bg-transparent text-edge"}`}>
                          {c.first && <span className={`mb-0.5 text-[9px] font-semibold uppercase ${on ? "text-white/70" : "text-muted"}`}>{dayFmt(c.date, { month: "short" })}</span>}
                          {dayFmt(c.date, { day: "numeric" })}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {selectedDay && (
                  <>
                    <p className="mt-6 text-center text-sm font-semibold">{dayFmt(selectedDay.date, { weekday: "long", month: "long", day: "numeric" })}</p>
                    <div className="mx-auto mt-3 grid max-w-md grid-cols-3 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Time">
                      {selectedDay.slots.map((s) => (
                        <button key={s.start} type="button" role="radio" aria-checked={start === s.start} onClick={() => { setStart(s.start); setErr(""); }}
                          className={`h-12 rounded-xl border text-sm font-semibold transition ${start === s.start ? sel : "border-edge bg-white hover:border-ink"}`}>{s.label}</button>
                      ))}
                    </div>
                  </>
                )}
                {info.days.every((d) => !d.slots.length) && <p className="text-sm text-muted">No open times in the next two weeks. Please call us.</p>}
              </>
            )}
          </Step>
          </div>
        </div>

        {/* Desktop: summary + Book button stay in view on the right. */}
        <aside className={`hidden ${formOpen ? "lg:block" : ""}`}>
          <div className="sticky top-6 flex flex-col gap-3">
            {summary}
            {errorBox}
            {bookButton}
            {consent}
          </div>
        </aside>
      </div>

      {/* Phone: progress + Book button pinned to the bottom. */}
      <div className={`fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 backdrop-blur lg:hidden ${formOpen ? "" : "hidden"}`}>
        <div className="mx-auto flex max-w-xl flex-col gap-2 px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
          <div className="flex items-center gap-2">
            {steps.map((s) => <span key={s.label} className={`h-1.5 flex-1 rounded-full transition-colors ${s.done ? (glass ? "bg-ink" : "bg-[var(--accent)]") : "bg-[#E4E1D8]"}`} />)}
          </div>
          {!ready && <p className="text-xs text-muted">Next: {steps.find((s) => !s.done)?.todo}</p>}
          {errorBox}
          {bookButton}
          {consent}
        </div>
      </div>
      {fx ? <p className="mt-10 pb-8 text-center text-xs text-muted">{name} · Powered by Fixro</p> : <SiteFooter info={frame} />}
    </main>
  );
}
