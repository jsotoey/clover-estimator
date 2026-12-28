"use client";
import { useState } from "react";
import { changedFields, cleanVisitFields, type VisitFields } from "@ce/core";
import { Sheet, type Visit } from "./VisitsList";
import { btnPrimary, btnSecondary } from "./ui";

const field = "w-full rounded-xl border border-line bg-white p-2.5 text-[15px]";

/** Fix any detail of a visit. A popup shows what it was and what it will be before anything is saved or emailed. */
export default function EditVisit({ visit, onDone }: { visit: Visit; onDone: (msg?: string) => void }) {
  const orig: VisitFields = {
    firstName: visit.first_name, lastName: visit.last_name, email: visit.email, phone: visit.phone, street: visit.street,
    unit: visit.unit ?? "", city: visit.city, zip: visit.zip, projectType: visit.project_type, details: visit.details,
  };
  const [f, setF] = useState<VisitFields>(orig);
  const [confirming, setConfirming] = useState(false);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof VisitFields, v: string) => setF((x) => ({ ...x, [k]: v }));
  const changes = changedFields(orig, f);

  function review() {
    const c = cleanVisitFields(f);
    if (!c.ok) return setErr(c.error);
    if (!changedFields(orig, c.f).length) return setErr("Nothing was changed.");
    setErr(""); setF(c.f); setConfirming(true);
  }
  async function save() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/bookings/${visit.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "edit", fields: f, notify }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setConfirming(false); setErr(j.error ?? "That didn't work."); return; }
    onDone(`Saved.${j.emailed ? " The customer was emailed the changes." : ""}${j.calendarNote ? ` ${j.calendarNote}` : ""}`);
  }
  const input = (k: keyof VisitFields, label: string, type = "text") => (
    <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">{label}
      <input className={field} type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} />
    </label>
  );
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-[#F1F3F6] p-3">
      <p className="font-semibold">Edit details</p>
      <div className="grid grid-cols-2 gap-2">{input("firstName", "First name")}{input("lastName", "Last name")}</div>
      {input("phone", "Phone", "tel")}
      {input("email", "Email", "email")}
      {input("street", "Street")}
      <div className="grid grid-cols-3 gap-2">{input("unit", "Unit")}{input("city", "City")}{input("zip", "ZIP")}</div>
      {input("projectType", "Project")}
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">Details
        <textarea className={field} rows={3} value={f.details} onChange={(e) => set("details", e.target.value)} />
      </label>
      {err && <p className="text-bad">{err}</p>}
      <button onClick={review} className={btnPrimary}>Review changes</button>
      <button onClick={() => onDone()} className="text-sm text-muted">Close</button>

      {confirming && (
        <Sheet onClose={() => setConfirming(false)}>
          <p className="font-display text-[22px] font-bold leading-tight">Confirm these changes</p>
          <div className="flex flex-col gap-3 rounded-2xl bg-[#F1F3F6] p-4 text-[15px]">
            {changes.map((c) => (
              <div key={c.key}>
                <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">{c.label}</p>
                <p className="text-muted line-through">{c.from}</p>
                <p className="font-semibold">{c.to}</p>
              </div>
            ))}
          </div>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#0E8A5F]" />
            <span>Email the customer what changed (sent to {f.email}).</span>
          </label>
          <button disabled={busy} onClick={save} className={btnPrimary}>{busy ? "Saving..." : "Save changes"}</button>
          <button onClick={() => setConfirming(false)} className={btnSecondary}>Back</button>
        </Sheet>
      )}
    </div>
  );
}
