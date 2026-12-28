import type { Email } from "./bookingEmail";

/** The customer details a shop can fix on a visit. */
export interface VisitFields {
  firstName: string; lastName: string; email: string; phone: string;
  street: string; unit: string; city: string; zip: string; projectType: string; details: string;
}

const LABELS: Record<keyof VisitFields, string> = {
  firstName: "First name", lastName: "Last name", email: "Email", phone: "Phone", street: "Street", unit: "Unit",
  city: "City", zip: "ZIP", projectType: "Project", details: "Details",
};
const MAX: Record<keyof VisitFields, number> = {
  firstName: 60, lastName: 60, email: 120, phone: 30, street: 120, unit: 30, city: 60, zip: 10, projectType: 80, details: 2000,
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Validate the edited details. Everything is trimmed; only the unit and details may be empty. */
export function cleanVisitFields(x: unknown): { ok: true; f: VisitFields } | { ok: false; error: string } {
  const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const f = {} as VisitFields;
  for (const k of Object.keys(LABELS) as (keyof VisitFields)[]) {
    const v = typeof r[k] === "string" ? (r[k] as string).trim() : "";
    if (v.length > MAX[k]) return { ok: false, error: `${LABELS[k]} is too long.` };
    if (!v && k !== "unit" && k !== "details") return { ok: false, error: `${LABELS[k]} can't be empty.` };
    f[k] = v;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return { ok: false, error: "That email doesn't look right." };
  const digits = f.phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return { ok: false, error: "That phone number doesn't look right." };
  return { ok: true, f };
}

/** What changed, for the confirm popup and the customer's email: label, old value, new value. */
export function changedFields(a: VisitFields, b: VisitFields): { key: keyof VisitFields; label: string; from: string; to: string }[] {
  return (Object.keys(LABELS) as (keyof VisitFields)[])
    .filter((k) => (a[k] ?? "").trim() !== (b[k] ?? "").trim())
    .map((k) => ({ key: k, label: LABELS[k], from: (a[k] ?? "").trim() || "(empty)", to: (b[k] ?? "").trim() || "(empty)" }));
}

/** "We updated your details" email: lists what changed so the customer can say if something is wrong. Plain words. */
export function visitDetailsUpdated(o: { storeName: string; firstName: string; email: string; changes: { label: string; from: string; to: string }[]; whenLabel: string; phone?: string | null; replyTo?: string | null }): Email {
  const first = o.firstName.trim() || "there";
  const reach = o.phone ? `Call or text ${o.phone}.` : "Just reply to this email.";
  const lines = o.changes.map((c) => `${c.label}: ${c.from} -> ${c.to}`);
  const text = [`Hi ${first},`, "", `We updated the details for your visit on ${o.whenLabel}:`, "", ...lines, "", `If anything is wrong, ${reach.charAt(0).toLowerCase()}${reach.slice(1)}`, "", o.storeName].join("\n");
  const rows = o.changes.map((c) => `<tr><td style="padding:4px 12px 4px 0;color:#6B6B78">${esc(c.label)}</td><td style="padding:4px 0"><s style="color:#6B6B78">${esc(c.from)}</s> &rarr; <b>${esc(c.to)}</b></td></tr>`).join("");
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111118">
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Hi ${esc(first)},</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">We updated the details for your visit on <b>${esc(o.whenLabel)}</b>:</p>
<table style="font-size:15px;margin:0 0 16px">${rows}</table>
<p style="margin:0 0 16px;font-size:15px">If anything is wrong, ${esc(reach.charAt(0).toLowerCase() + reach.slice(1))}</p>
<p style="margin:0;font-size:15px"><b>${esc(o.storeName)}</b></p></div>`;
  return { to: o.email.trim(), replyTo: o.replyTo ?? undefined, subject: `Your visit details were updated: ${o.storeName}`, text, html };
}
