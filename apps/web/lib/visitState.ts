/**
 * Where a booked visit stands, by the clock and by what happened after it:
 * upcoming → happening now → (past) how did it go? → estimate started / sent / accepted, visited, or no-show.
 * One place so the calendar, Today and the list all say the same thing.
 */
export type VisitTone = "good" | "warn" | "bad" | "plain" | "info";
export type VisitInput = {
  starts_at: string; minutes: number; status: string;
  outcome?: string | null; estimate_status?: string | null; estimate_accepted?: boolean | null;
};
export type VisitState = { label: string; tone: VisitTone; needsYou: boolean; past: boolean };

/** `calendar` says where this store keeps its visits, so the words match: Google stores never say "Clover". */
export function visitState(v: VisitInput, now = Date.now(), calendar: "clover" | "google" = "clover"): VisitState {
  const where = calendar === "google" ? "your calendar" : "Clover";
  const start = Date.parse(v.starts_at);
  const end = start + (v.minutes || 30) * 60_000;
  const past = now >= end;
  if (v.status === "cancelled") return { label: "Cancelled", tone: "plain", needsYou: false, past };
  // What happened after the visit wins once there's an answer.
  if (v.estimate_status) {
    if (["drafting", "ready_for_review"].includes(v.estimate_status)) return { label: "Estimate started", tone: "warn", needsYou: true, past };
    if (v.estimate_accepted) return { label: "Estimate accepted", tone: "good", needsYou: false, past };
    if (["approved", "sending"].includes(v.estimate_status)) return { label: "Estimate going out", tone: "info", needsYou: false, past };
    if (v.estimate_status === "sent") return { label: "Estimate sent", tone: "info", needsYou: false, past };
    if (v.estimate_status === "failed") return { label: "Estimate didn't send", tone: "bad", needsYou: true, past };
  }
  if (v.outcome === "done") return { label: "Visited", tone: "good", needsYou: false, past };
  if (v.outcome === "no_show") return { label: "No-show", tone: "plain", needsYou: false, past };
  if (v.status === "failed") return { label: `Not on ${where}`, tone: "bad", needsYou: true, past };
  if (now >= start && now < end) return { label: "Happening now", tone: "good", needsYou: false, past: false };
  if (past) return { label: "How did it go?", tone: "warn", needsYou: true, past };
  if (v.status === "booked") return { label: calendar === "google" ? "On your calendar" : "On Clover calendar", tone: "good", needsYou: false, past };
  if (v.status === "to_book" || v.status === "booking") return { label: `Adding to ${where === "Clover" ? "Clover" : "your calendar"}`, tone: "warn", needsYou: false, past };
  if (v.status === "test_run") return { label: "Not added (test)", tone: "warn", needsYou: false, past };
  return { label: v.status, tone: "plain", needsYou: false, past };
}
