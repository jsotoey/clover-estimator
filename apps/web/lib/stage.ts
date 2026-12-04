/**
 * Where an estimate is in its life, for the progress bar and the "what's next" line.
 * One place so the list, the estimate screen and Today all say the same thing.
 */
export type StageInput = {
  status: string;
  error: string | null;
  acceptedAt: string | null;
  invoices: { kind: string; status: string }[];
  install: string | null; // installs.status (to_book, booking, tentative, to_confirm, confirmed, done, failed…), or null
};
export type Tone = "good" | "warn" | "bad" | "plain";
export type Group = "needs" | "waiting" | "paid" | "other";

export const isPaid = (s: string) => s === "paid" || s === "paid_in_person";
/** Install statuses that mean it's on the calendar (penciled in, confirmed, or done). */
export const installSet = (s: string | null) => !!s && ["tentative", "to_confirm", "confirmed", "done"].includes(s);

/** The three words the app uses everywhere: your move, their move, finished. */
export const GROUP_LABEL: Record<Group, string> = { needs: "To do", waiting: "Waiting", paid: "Done", other: "Other" };

export function stage(x: StageInput): {
  steps: string[]; done: number; tone: Tone; tag: string; next: string; group: Group;
} {
  const inv = x.invoices ?? [];
  const hasDeposit = !inv.length || inv.some((i) => i.kind === "deposit") || !!x.install;
  const steps = hasDeposit ? ["Sent", "Accepted", "Deposit", "Install", "Paid"] : ["Sent", "Accepted", "Paid"];
  const r = (done: number, tone: Tone, tag: string, next: string, group: Group) => ({ steps, done, tone, tag, next, group });

  switch (x.status) {
    case "failed": return r(0, "bad", "Needs you", "Didn't go into Clover. Open to retry.", "needs");
    case "needs_login": case "needs_code": return r(0, "bad", "Needs you", "Clover sign-in needed", "needs");
    case "approved": case "sending": return r(0, "warn", "Working", "Going into Clover now", "waiting");
    case "ready_for_review": return r(0, "warn", "Draft", "Ready to review and send", "needs");
    case "drafting": return r(0, "plain", "Draft", "Not finished: tap to keep going", "needs");
  }
  if (x.status !== "sent") return r(0, "plain", x.status, "", "other");
  if ((x.error ?? "").startsWith("dry run")) return r(1, "plain", "Test", "Test run, nothing went to the customer", "other");

  if (inv.some((i) => i.status === "failed")) return r(x.acceptedAt ? 2 : 1, "bad", "Needs you", "An invoice didn't go through", "needs");
  if (x.install === "failed") return r(3, "bad", "Needs you", "Install didn't book in Clover", "needs");
  if (inv.length && inv.every((i) => isPaid(i.status)) && inv.some((i) => i.kind === "balance"))
    return r(steps.length, "good", "Paid", "Paid in full", "paid");
  if (!x.acceptedAt) return r(1, "warn", "Waiting", "Waiting for the customer to accept", "waiting");

  const dep = inv.find((i) => i.kind === "deposit");
  const bal = inv.find((i) => i.kind === "balance");
  if (hasDeposit) {
    if (!dep || !isPaid(dep.status)) {
      if (dep?.status === "sent") return r(2, "warn", "Deposit sent", "Waiting for the deposit", "waiting");
      if (dep && ["approved", "sending", "waiting"].includes(dep.status)) return r(2, "warn", "Working", "Deposit invoice going out", "waiting");
      return r(2, "good", "Accepted", "Send the deposit invoice", "needs");
    }
    if (!installSet(x.install)) {
      if (x.install && ["to_book", "booking", "to_reschedule"].includes(x.install)) return r(3, "warn", "Deposit paid", "Booking the install in Clover", "waiting");
      return r(3, "good", "Deposit paid", "Install next", "waiting");
    }
    if (bal?.status === "sent") return r(4, "warn", "Install booked", "Waiting for the balance", "waiting");
    if (bal && ["approved", "sending", "waiting"].includes(bal.status)) return r(4, "warn", "Working", "Balance invoice going out", "waiting");
    return r(4, "good", "Install booked", "Send the balance after the install", "waiting");
  }
  if (bal?.status === "sent") return r(2, "warn", "Invoiced", "Waiting for payment", "waiting");
  return r(2, "good", "Accepted", "Send the invoice", "needs");
}

export const initials = (name: string | null | undefined) =>
  (name ?? "?").replace(/^test\s+/i, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

/** The tiles on the Estimates screen, in the order a job moves through them. */
export type Bucket = "fix" | "draft" | "yes" | "deposit" | "install" | "done" | "other";
export const BUCKETS: { key: Exclude<Bucket, "other">; label: string; empty: string }[] = [
  { key: "fix", label: "Needs fixing", empty: "Nothing broken." },
  { key: "draft", label: "Drafts", empty: "No unfinished estimates." },
  { key: "yes", label: "Waiting for a yes", empty: "No one is deciding right now." },
  { key: "deposit", label: "Deposit due", empty: "No deposits due." },
  { key: "install", label: "Installs", empty: "No installs coming up." },
  { key: "done", label: "Paid", empty: "Nothing paid yet." },
];

/** Which tile an estimate sits under (uses the same stage() as the rest of the app). */
export function bucket(x: StageInput): Bucket {
  const s = stage(x);
  if (s.tone === "bad") return "fix";
  if (x.status === "drafting" || x.status === "ready_for_review") return "draft";
  if (s.group === "paid") return "done";
  if (x.status !== "sent" || s.group === "other") return x.status === "approved" || x.status === "sending" ? "yes" : "other";
  if (!x.acceptedAt) return "yes";
  // Accepted: deposit step (if this job has one), then the install, then the balance.
  if (s.steps.length === 5) return s.done <= 2 ? "deposit" : "install";
  return "install";
}
