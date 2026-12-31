"use client";
import { useEffect, useRef, useState } from "react";
import type { DaySlots } from "@ce/core";

/**
 * Scripted booking assistant (no AI): a short chat that asks the same things the form does and hands the
 * answers to the page's own booking call. Fixro look (violet on warm white) so it reads as one product;
 * restyle per store later through the `assistant` and color props.
 */
export interface ChatAnswers { firstName: string; lastName: string; phone: string; email: string; street: string; unit: string; city: string; zip: string; propType: string; projectType: string; details: string; start: string }
interface Msg { from: "bot" | "me"; text: string }
type Step = "start" | "first" | "last" | "phone" | "email" | "address" | "town" | "zip" | "prop" | "project" | "details" | "day" | "time" | "confirm" | "sending" | "done";

const V = "#5839D0", VL = "#EAE6F8", INK = "#1C1B22", MUT = "#6A6560", LINE = "#D5D0C6";
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const dayFmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });

export default function ChatBooker({ storeName, assistant = "Peter", service, projectTypes, days, minutes, onBook, onForm }: {
  storeName: string; assistant?: string; service: string; projectTypes: string[]; days: DaySlots[]; minutes: number;
  onBook: (a: ChatAnswers) => Promise<string | null>; onForm: () => void;
}) {
  const first = assistant;
  const [msgs, setMsgs] = useState<Msg[]>([{ from: "bot", text: `Hi, I'm ${first}, ${storeName}'s virtual assistant. I can book your free ${service.toLowerCase().replace(/&/g, "and")} visit in about a minute.` }]);
  const [step, setStep] = useState<Step>("start");
  const [a, setA] = useState<ChatAnswers>({ firstName: "", lastName: "", phone: "", email: "", street: "", unit: "", city: "", zip: "", propType: "", projectType: "", details: "", start: "" });
  const [text, setText] = useState("");
  const [day, setDay] = useState("");
  const [sugs, setSugs] = useState<{ id: string; text: string }[]>([]);
  const [typing, setTyping] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openDays = days.filter((d) => d.slots.length).slice(0, 6);

  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" }); }, [msgs, step, typing, sugs]);

  /** Say something as the assistant after a short "typing" beat, then show the next step. */
  function say(lines: string[], next: Step) {
    setTyping(true); setStep("sending" as Step); // hides inputs while she "types"
    window.setTimeout(() => { setMsgs((m) => [...m, ...lines.map((t) => ({ from: "bot" as const, text: t }))]); setTyping(false); setStep(next); }, 450);
  }
  const me = (t: string) => setMsgs((m) => [...m, { from: "me", text: t }]);
  function put(patch: Partial<ChatAnswers>) { setA((x) => ({ ...x, ...patch })); }

  function begin() { me("Book a free visit"); say(["Great. What's your first name?"], "first"); }
  function submitText(e?: React.FormEvent) {
    e?.preventDefault();
    const v = text.trim(); if (!v) return;
    if (step === "first") { me(v); put({ firstName: v }); setText(""); say([`Nice to meet you, ${v}. And your last name?`], "last"); }
    else if (step === "last") { me(v); put({ lastName: v }); setText(""); say(["Best mobile number to reach you?"], "phone"); }
    else if (step === "phone") {
      if (digits(v).length !== 10) { say(["That number looks short. Can you send all 10 digits?"], "phone"); setText(""); return; }
      me(v); put({ phone: v }); setText(""); say(["And your email, so I can send the confirmation?"], "email");
    } else if (step === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { say(["Hmm, that email doesn't look right. Try again?"], "email"); setText(""); return; }
      me(v); put({ email: v }); setText(""); say(["Where's the job? Start typing the street address."], "address");
    } else if (step === "address") { /* handled by suggestions */ }
    else if (step === "town") { me(v); put({ city: v }); setText(""); say(["And the ZIP code?"], "zip"); }
    else if (step === "zip") {
      if (!/^\d{5}$/.test(v)) { say(["I need a 5-digit ZIP."], "zip"); setText(""); return; }
      me(v); put({ zip: v }); setText(""); say(["Is it a home or a business?"], "prop");
    } else if (step === "details") {
      if (v.length < 5) { say(["Add a few more words so we come prepared."], "details"); setText(""); return; }
      me(v); put({ details: v }); setText(""); say(["Got it. Which day works best?"], "day");
    }
  }
  function typeAddress(v: string) {
    setText(v);
    if (timer.current) clearTimeout(timer.current);
    if (v.trim().length < 3) { setSugs([]); return; }
    timer.current = setTimeout(async () => {
      try {
        const j = await (await fetch(`/api/address/lookup?suggest=${encodeURIComponent(v)}`, { cache: "no-store" })).json();
        setSugs(j.ok ? (j.suggestions ?? []) : []);
        if (!j.ok) setSugs([]);
      } catch { setSugs([]); }
    }, 250);
  }
  async function pickAddress(sg: { id: string; text: string }) {
    setSugs([]); me(sg.text); setText("");
    try {
      const j = await (await fetch(`/api/address/lookup?place_id=${encodeURIComponent(sg.id)}`, { cache: "no-store" })).json();
      if (j.found) { put({ street: j.street, city: j.city, zip: j.zip }); say([`${j.street}, ${j.city}. Is it a home or a business?`], "prop"); return; }
    } catch { /* fall through */ }
    put({ street: sg.text }); say(["Thanks. Which town is it in?"], "town");
  }
  function typedAddress() {
    const v = text.trim(); if (v.length < 4) return;
    me(v); put({ street: v }); setText(""); setSugs([]); say(["Thanks. Which town is it in?"], "town");
  }
  function chooseDay(d: string) { me(dayFmt(d, { weekday: "long", month: "short", day: "numeric" })); setDay(d); say(["And what time?"], "time"); }
  function chooseTime(s: { start: string; label: string }) {
    me(s.label); put({ start: s.start });
    const dl = dayFmt(day, { weekday: "long", month: "long", day: "numeric" });
    say([`${a.firstName}, that's ${dl} at ${s.label}, at ${a.street}. Should I book it?`], "confirm");
  }
  async function confirm() {
    me("Yes, book it"); setStep("sending"); setTyping(true);
    const err = await onBook(a);
    setTyping(false);
    if (err) { setMsgs((m) => [...m, { from: "bot", text: err }]); setStep("day"); setDay(""); }
    else { setMsgs((m) => [...m, { from: "bot", text: "You're booked. I just emailed your confirmation." }]); setStep("done"); }
  }

  const chip = { border: `1.5px solid ${V}`, color: V, background: "#fff" } as const;
  const chipCls = "rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95";
  const textStep = ["first", "last", "phone", "email", "address", "town", "zip", "details"].includes(step);
  const placeholders: Partial<Record<Step, string>> = { first: "First name", last: "Last name", phone: "(908) 555-0123", email: "you@email.com", address: "Start typing the street address", town: "Town", zip: "ZIP code", details: "Rough size, which room, anything we should know" };

  return (
    <section aria-label={`Chat with ${first}`} className="overflow-hidden rounded-[28px] bg-white" style={{ border: `1px solid ${LINE}`, boxShadow: "0 18px 50px rgba(88,57,208,0.14)", color: INK, fontFamily: '"Inter Variable", system-ui, sans-serif' }}>
      <div className="flex items-center gap-3 px-5 py-4" style={{ background: `linear-gradient(135deg, ${V}, #7B5BE6)`, color: "#fff" }}>
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: "rgba(255,255,255,.2)" }} aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><path d="M5 10v4M9 7v10M13 4v16M17 8v8M21 11v2" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold leading-tight">{first}</p>
          <p className="text-[13px] leading-tight text-white/80">{storeName} virtual assistant</p>
        </div>
        <span className="h-2.5 w-2.5 rounded-full bg-[#7CE0A3]" aria-label="Online" />
      </div>

      <div ref={box} className="flex max-h-[520px] min-h-[300px] flex-col gap-2 overflow-y-auto px-4 py-4" style={{ background: "#FAF8F4" }} aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={`max-w-[86%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-[15px] leading-snug ${m.from === "me" ? "self-end rounded-br-md text-white" : "self-start rounded-bl-md bg-white"}`}
            style={m.from === "me" ? { background: V } : { border: `1px solid ${LINE}` }}>{m.text}</div>
        ))}
        {typing && <div className="self-start rounded-2xl rounded-bl-md bg-white px-4 py-3" style={{ border: `1px solid ${LINE}` }}><span className="inline-flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="h-2 w-2 animate-pulse rounded-full" style={{ background: V, animationDelay: `${i * 150}ms` }} />)}</span></div>}
      </div>

      <div className="flex flex-col gap-3 px-4 pb-4 pt-3" style={{ borderTop: `1px solid ${LINE}` }}>
        {step === "start" && <div className="flex flex-wrap gap-2"><button type="button" onClick={begin} className={chipCls} style={{ background: V, color: "#fff" }}>Book a free visit</button><button type="button" onClick={onForm} className={chipCls} style={chip}>I'd rather fill out the form</button></div>}
        {step === "prop" && <div className="flex flex-wrap gap-2">{["Residential", "Commercial", "Other"].map((t) => <button key={t} type="button" className={chipCls} style={chip} onClick={() => { me(t); put({ propType: t }); say(["What do you need done?"], "project"); }}>{t}</button>)}</div>}
        {step === "project" && <div className="flex flex-wrap gap-2">{projectTypes.map((t) => <button key={t} type="button" className={chipCls} style={chip} onClick={() => { me(t); put({ projectType: t }); say(["Tell me a little about it."], "details"); }}>{t}</button>)}</div>}
        {step === "day" && <div className="flex flex-wrap gap-2">{openDays.map((d) => <button key={d.date} type="button" className={chipCls} style={chip} onClick={() => chooseDay(d.date)}>{dayFmt(d.date, { weekday: "short", month: "short", day: "numeric" })}</button>)}{!openDays.length && <p className="text-sm" style={{ color: MUT }}>No open times right now. Please call us.</p>}</div>}
        {step === "time" && <div className="flex flex-wrap gap-2">{(days.find((d) => d.date === day)?.slots ?? []).map((s) => <button key={s.start} type="button" className={chipCls} style={chip} onClick={() => chooseTime(s)}>{s.label}</button>)}<button type="button" className={chipCls} style={{ color: MUT }} onClick={() => { setDay(""); setStep("day"); }}>Different day</button></div>}
        {step === "confirm" && <div className="flex flex-wrap gap-2"><button type="button" onClick={confirm} className={chipCls} style={{ background: V, color: "#fff" }}>Yes, book it</button><button type="button" onClick={() => { setDay(""); say(["No problem. Which day works better?"], "day"); }} className={chipCls} style={chip}>Pick another time</button></div>}
        {step === "done" && <p className="text-sm" style={{ color: MUT }}>Need to change it? Use the link in your confirmation email.</p>}
        {step === "address" && sugs.length > 0 && (
          <ul className="overflow-hidden rounded-xl" style={{ border: `1px solid ${LINE}` }} role="listbox">
            {sugs.map((sg) => <li key={sg.id}><button type="button" role="option" aria-selected="false" onClick={() => pickAddress(sg)} className="block w-full px-4 py-3 text-left text-sm hover:bg-black/5">{sg.text}</button></li>)}
          </ul>
        )}
        {textStep && (
          <form onSubmit={(e) => { e.preventDefault(); if (step === "address") typedAddress(); else submitText(); }} className="flex items-center gap-2">
            <input autoFocus value={text} onChange={(e) => (step === "address" ? typeAddress(e.target.value) : setText(e.target.value))} placeholder={placeholders[step]}
              type={step === "email" ? "email" : step === "phone" ? "tel" : "text"} inputMode={step === "zip" ? "numeric" : undefined} maxLength={step === "details" ? 1500 : 120}
              className="h-12 min-w-0 flex-1 rounded-full px-5 text-base outline-none" style={{ border: `1.5px solid ${LINE}`, background: "#fff" }} />
            <button type="submit" aria-label="Send" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white" style={{ background: V }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
