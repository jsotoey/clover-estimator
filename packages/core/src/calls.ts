/**
 * Phone receptionist calls: what to count and how to word it. Pure functions (no database, no network).
 * Minutes are billed per started minute, so a 61-second call counts as 2.
 */
export type CallOutcome = "booked" | "urgent" | "message" | "transferred" | "info" | "no_answer";

export const callMinutes = (seconds: number): number => (seconds > 0 ? Math.ceil(seconds / 60) : 0);

export interface Usage { used: number; plan: number; pct: number; level: "ok" | "warn" | "over"; left: number }

/** Where a store stands against its monthly call minutes. "warn" starts at 80%. */
export function usageOf(usedMinutes: number, planMinutes: number): Usage {
  const plan = Math.max(1, Math.round(planMinutes));
  const used = Math.max(0, Math.round(usedMinutes));
  const pct = Math.round((used / plan) * 100);
  return { used, plan, pct, level: used >= plan ? "over" : pct >= 80 ? "warn" : "ok", left: Math.max(0, plan - used) };
}

/** Plain label for the list: what the call ended up being. */
export function outcomeLabel(o: string | null | undefined, urgent?: boolean): string {
  if (urgent) return "Urgent";
  switch (o) {
    case "booked": return "Booked a visit";
    case "message": return "Left a question";
    case "transferred": return "Wanted a person";
    case "no_answer": return "Hung up";
    case "info": return "Just asking";
    default: return "Call";
  }
}

/** Retell sends durations in milliseconds, timestamps in epoch milliseconds. */
export function secondsFromCall(c: { duration_ms?: unknown; start_timestamp?: unknown; end_timestamp?: unknown }): number {
  const ms = typeof c.duration_ms === "number" ? c.duration_ms
    : typeof c.start_timestamp === "number" && typeof c.end_timestamp === "number" ? c.end_timestamp - c.start_timestamp : 0;
  return ms > 0 ? Math.round(ms / 1000) : 0;
}

/** Retell's disconnection reasons that mean "handed to a person". */
export const wasTransferred = (reason: unknown): boolean => reason === "call_transfer";
