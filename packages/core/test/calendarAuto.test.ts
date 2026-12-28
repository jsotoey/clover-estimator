import { describe, expect, it } from "vitest";
import { autoCalendarShares, needsAutoCalendar } from "../src/calendarAuto";

describe("needsAutoCalendar", () => {
  it("creates one only when booking is on and there is no calendar", () => {
    expect(needsAutoCalendar({ enabled: true, googleCalendarId: null })).toBe(true);
    expect(needsAutoCalendar({ enabled: false, googleCalendarId: null })).toBe(false);
    expect(needsAutoCalendar({ enabled: true, googleCalendarId: "abc@group.calendar.google.com" })).toBe(false);
  });
});

describe("autoCalendarShares", () => {
  it("shares view-only with the notification email when nobody was listed", () => {
    expect(autoCalendarShares({ notifyEmail: "shop@example.com", calendarShares: [] })).toEqual([{ email: "shop@example.com", role: "reader" }]);
  });
  it("leaves the list alone when the owner already chose people", () => {
    expect(autoCalendarShares({ notifyEmail: "shop@example.com", calendarShares: [{ email: "a@b.co", role: "writer" }] })).toEqual([]);
  });
  it("shares with no one when there is no email", () => {
    expect(autoCalendarShares({ notifyEmail: null, calendarShares: [] })).toEqual([]);
  });
});
