"use client";
import { useEffect, useState } from "react";
import { card, btnPrimary, SectionLabel } from "./ui";

/** Signature, phone, website and the self-serve cut-off: what customers see at the bottom of every email, and in drafted texts. */
export default function MessageSettings({ onSaved }: { onSaved?: (signature: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ signature: "", phone: "", websiteUrl: "", changeHours: "24", shopHours: "", reviewUrl: "", reviewAuto: false, storeName: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch("/api/signature", { cache: "no-store" }).then((r) => r.json()).then((j) =>
      setF({ signature: j.signature ?? "", phone: j.phone ?? "", websiteUrl: j.websiteUrl ?? "", changeHours: String(j.changeHours ?? 24), shopHours: j.shopHours ?? "", reviewUrl: j.reviewUrl ?? "", reviewAuto: !!j.reviewAuto, storeName: j.storeName ?? "" })).catch(() => {});
  }, [open]);

  async function save() {
    setBusy(true); setMsg("");
    const r = await fetch("/api/signature", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ signature: f.signature, phone: f.phone, websiteUrl: f.websiteUrl, changeHours: Number(f.changeHours), shopHours: f.shopHours, reviewUrl: f.reviewUrl, reviewAuto: f.reviewAuto && !!f.reviewUrl.trim() }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg(r.ok ? "Saved. New emails use this." : j.error ?? "That didn't work.");
    if (r.ok) onSaved?.(j.signature ?? null);
  }
  const input = "h-12 w-full rounded-xl border border-edge bg-white px-3 text-[15px]";
  return (
    <section className={`${card} flex flex-col gap-3 p-4`}>
      <button className="flex items-center justify-between text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="font-display text-[17px] font-bold">Messages to customers</span>
        <span className="text-sm font-semibold text-brand">{open ? "Close" : "Edit"}</span>
      </button>
      {!open && <p className="text-sm text-muted">Your signature, phone and the cancel/reschedule rule.</p>}
      {open && (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5"><SectionLabel>Signature</SectionLabel>
            <textarea value={f.signature} onChange={(e) => setF({ ...f, signature: e.target.value })} rows={4} maxLength={500} placeholder={`${f.storeName || "Your business"}\n(555) 555-5555`}
              className="w-full rounded-xl border border-edge bg-white p-3 text-[15px]" />
            <span className="text-xs text-muted">Goes at the bottom of confirmation, change and cancel emails, and the texts you send from the app. Empty uses the business name.</span>
          </label>
          <label className="flex flex-col gap-1.5"><SectionLabel>Phone customers should call or text</SectionLabel>
            <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className={input} /></label>
          <label className="flex flex-col gap-1.5"><SectionLabel>Website</SectionLabel>
            <input value={f.websiteUrl} onChange={(e) => setF({ ...f, websiteUrl: e.target.value })} inputMode="url" placeholder="https://" className={input} />
            <span className="text-xs text-muted">Linked in emails and added to the customer&apos;s calendar entry.</span></label>
          <label className="flex flex-col gap-1.5"><SectionLabel>Opening hours</SectionLabel>
            <textarea value={f.shopHours} onChange={(e) => setF({ ...f, shopHours: e.target.value })} rows={4} maxLength={400} placeholder={"Mon–Fri · 8–4\nSaturday · 9–1\nSunday · Closed"}
              className="w-full rounded-xl border border-edge bg-white p-3 text-[15px]" />
            <span className="text-xs text-muted">One line per row. Shown at the bottom of the booking page and the customer&apos;s visit page.</span></label>
          <label className="flex flex-col gap-1.5"><SectionLabel>Customers can cancel or move it themselves until</SectionLabel>
            <div className="flex items-center gap-2"><input value={f.changeHours} onChange={(e) => setF({ ...f, changeHours: e.target.value.replace(/\D/g, "") })} inputMode="numeric" className={`${input} w-24`} /><span className="text-[15px]">hours before the visit</span></div>
            <span className="text-xs text-muted">After that they&apos;re asked to call or text you.</span></label>
          <label className="flex flex-col gap-1.5"><SectionLabel>Google review link</SectionLabel>
            <input value={f.reviewUrl} onChange={(e) => setF({ ...f, reviewUrl: e.target.value })} inputMode="url" placeholder="https://g.page/r/..." className={input} />
            <span className="text-xs text-muted">Sent to customers when you tap &quot;Ask for a Google review&quot; on a finished job.</span></label>
          <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" checked={f.reviewAuto} disabled={!f.reviewUrl.trim()} onChange={(e) => setF({ ...f, reviewAuto: e.target.checked })} className="h-5 w-5" />
            Send it automatically when I mark a job complete</label>
          <button disabled={busy} onClick={save} className={btnPrimary}>{busy ? "Saving…" : "Save"}</button>
          {msg && <p className="text-sm text-muted">{msg}</p>}
        </div>
      )}
    </section>
  );
}
