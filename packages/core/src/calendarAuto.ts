import type { BookingSettings } from "./booking";

/** Turning booking on for a store with no calendar yet should create one. */
export function needsAutoCalendar(s: Pick<BookingSettings, "enabled" | "googleCalendarId">): boolean {
  return s.enabled && !s.googleCalendarId;
}

/**
 * Who the auto-created calendar is shared with when nobody was listed: the shop's notification email, view only.
 * View only is the safe default (a shop's own Google Workspace may block edits by outsiders, and the app is where visits
 * get moved); the owner can upgrade the role in the store settings.
 */
export function autoCalendarShares(s: Pick<BookingSettings, "notifyEmail" | "calendarShares">): { email: string; role: "reader" | "writer" }[] {
  if (s.calendarShares.length || !s.notifyEmail) return [];
  return [{ email: s.notifyEmail, role: "reader" }];
}
