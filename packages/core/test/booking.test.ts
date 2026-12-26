import { describe, expect, it } from "vitest";
import { bookingSettings, cleanShares, checkBookingRequest, fitsHours, isOpen, openSlots, visitNote, zonedInstant, zonedClock } from "../src/booking";

const leal = bookingSettings({
  enabled: true, service: "Free Measure & Estimate", employee: "Estimator",
  minutes: 30, bufferMinutes: 45, noticeHours: 24, maxDays: 14, stepMinutes: 15,
  hours: { mon: ["08:00", "12:00"], tue: ["08:00", "12:00"], wed: ["08:00", "12:00"], thu: ["08:00", "12:00"], fri: ["08:00", "12:00"], sat: ["09:00", "12:00"] },
});
// Mon Nov 23 2026, 10:49 AM New York (EST = UTC-5)
const now = Date.parse("2026-11-23T15:49:00Z");

describe("time zone helpers", () => {
  it("converts New York wall time to UTC, across daylight saving", () => {
    expect(new Date(zonedInstant("2026-11-24", "08:00", "America/New_York")).toISOString()).toBe("2026-11-24T13:00:00.000Z");
    expect(new Date(zonedInstant("2026-07-01", "08:00", "America/New_York")).toISOString()).toBe("2026-07-01T12:00:00.000Z");
    expect(zonedClock(Date.parse("2026-11-24T14:15:00Z"), "America/New_York")).toBe("9:15 AM");
  });
});

describe("open slots", () => {
  const days = openSlots(leal, now, []);
  it("covers 14 days starting tomorrow", () => {
    expect(days).toHaveLength(14);
    expect(days[0].date).toBe("2026-11-24");
    expect(days[13].date).toBe("2026-12-07");
  });
  it("needs 24 hours notice: tomorrow starts at 11:00, not earlier", () => {
    expect(days[0].slots.map((s) => s.label)).toEqual(["11:00 AM", "11:15 AM", "11:30 AM"]);
  });
  it("mornings only; the visit must end by noon", () => {
    const wed = days[1];
    expect(wed.slots[0].label).toBe("8:00 AM");
    expect(wed.slots.at(-1)!.label).toBe("11:30 AM");
  });
  it("Saturday 9 to 12, Sunday closed", () => {
    const sat = days.find((d) => d.weekday === "sat")!;
    expect(sat.slots[0].label).toBe("9:00 AM");
    expect(days.find((d) => d.weekday === "sun")!.slots).toEqual([]);
  });
  it("blocks the visit plus 45 minutes of drive time on both sides", () => {
    const booked = { start: zonedInstant("2026-11-25", "09:00", leal.timeZone), minutes: 30, bufferMinutes: 45 };
    const wed = openSlots(leal, now, [booked])[1].slots.map((s) => s.label);
    // 8:00 ends 8:30 + 45 = 9:15 > 9:00, so 8:00 clashes; anything before 10:15 clashes after.
    expect(wed).toEqual(["10:15 AM", "10:30 AM", "10:45 AM", "11:00 AM", "11:15 AM", "11:30 AM"]);
  });
  it("isOpen rejects a taken or made-up time", () => {
    const start = new Date(zonedInstant("2026-11-25", "10:15", leal.timeZone)).toISOString();
    expect(isOpen(leal, now, [], start)).toBe(true);
    expect(isOpen(leal, now, [{ start: Date.parse(start), minutes: 30, bufferMinutes: 45 }], start)).toBe(false);
    expect(isOpen(leal, now, [], "2026-11-25T15:07:00.000Z")).toBe(false);
  });
});

describe("Clover service longer than our visit", () => {
  const long = bookingSettings({ ...leal, cloverMinutes: 75 });
  it("stops offering starts that would run past noon in Clover", () => {
    const tue = openSlots(long, now, []).find((d) => d.date === "2026-12-01")!;
    expect(tue.slots.at(-1)!.label).toBe("10:45 AM");
    expect(openSlots(leal, now, []).find((d) => d.date === "2026-12-01")!.slots.at(-1)!.label).toBe("11:30 AM");
  });
  it("reschedule guard: 11:30 fails with a 75-minute service, fine at 30", () => {
    const t = zonedInstant("2026-12-01", "11:30", "America/New_York");
    expect(fitsHours(long, t)).toBe(false);
    expect(fitsHours(leal, t)).toBe(true);
    expect(fitsHours(long, zonedInstant("2026-12-01", "14:00", "America/New_York"))).toBe(true);
  });
  it("an older visit saved as 30 minutes still blocks Clover's 75", () => {
    const nine = zonedInstant("2026-12-01", "09:00", "America/New_York");
    const tue = openSlots(long, now, [{ start: nine, minutes: 30, bufferMinutes: 45 }]).find((d) => d.date === "2026-12-01")!;
    expect(tue.slots.map((x) => x.label)).not.toContain("10:30 AM"); // 9:00 + 75 + 45 = 11:00
    expect(tue.slots.map((x) => x.label)).toEqual([]);
  });
  it("ignores a junk value", () => {
    expect(bookingSettings({ ...leal, cloverMinutes: "x" }).cloverMinutes).toBe(null);
  });
});

describe("settings", () => {
  it("falls back to safe defaults and drops bad hours", () => {
    const s = bookingSettings({ minutes: -5, hours: { mon: ["12:00", "08:00"], tue: ["08:00", "12:00"] } });
    expect(s.enabled).toBe(false);
    expect(s.minutes).toBe(15);
    expect(s.hours).toEqual({ tue: ["08:00", "12:00"] });
  });
});

describe("booking request", () => {
  const good = {
    firstName: "Test", lastName: "Soto", email: "jon@example.com", phone: "(917) 328-3255",
    street: "12 Main St", city: "Union", zip: "07083", projectType: "Mirror", details: "Bathroom mirror 36x48", start: "2026-11-25T15:15:00.000Z",
  };
  it("accepts a complete request", () => expect(checkBookingRequest(good)).toEqual([]));
  it("refuses angle brackets in a name", () => expect(checkBookingRequest({ ...good, firstName: "<script>alert(1)</script>" })).toEqual(["Please use just letters in your name."]));
  it("lists what's missing in plain English", () => {
    expect(checkBookingRequest({ ...good, zip: "7083", phone: "555" })).toEqual(["Add a 10-digit phone number.", "Add a 5-digit ZIP code."]);
  });
  it("note for Clover keeps the address and fits Clover's 200 characters", () => {
    const n = visitNote({ ...good, details: "x".repeat(600) }, 2);
    expect(n.startsWith("ADDRESS: 12 Main St, Union, 07083. PHONE: (917) 328-3255. Mirror (2 photos in app): ")).toBe(true);
    expect(n.length).toBeLessThanOrEqual(200);
  });
});

import { usHoliday, openSlots as slotsFor, bookingSettings as settingsFor } from "../src/booking";
describe("holidays and closed days", () => {
  it("knows the 2026 holidays", () => {
    expect(usHoliday("2026-11-26")).toBe("Thanksgiving");
    expect(usHoliday("2026-11-27")).toBe("Day after Thanksgiving");
    expect(usHoliday("2026-05-25")).toBe("Memorial Day");
    expect(usHoliday("2026-09-07")).toBe("Labor Day");
    expect(usHoliday("2026-12-25")).toBe("Christmas");
    expect(usHoliday("2026-11-25")).toBeNull();
    expect(usHoliday("2026-11-20")).toBeNull();
  });
  it("no slots on Thanksgiving or a closed day; holidays can be turned off", () => {
    const now = Date.parse("2026-11-23T17:00:00Z");
    const on = settingsFor({ enabled: true, closedDates: ["2026-12-02"] });
    const days = slotsFor(on, now, []);
    expect(days.find((d) => d.date === "2026-11-26")!.slots).toHaveLength(0);
    expect(days.find((d) => d.date === "2026-12-02")!.slots).toHaveLength(0);
    expect(days.find((d) => d.date === "2026-12-01")!.slots.length).toBeGreaterThan(0);
    const off = settingsFor({ enabled: true, holidays: false });
    expect(slotsFor(off, now, []).find((d) => d.date === "2026-11-26")!.slots.length).toBeGreaterThan(0);
  });
});

describe("calendar shares", () => {
  it("keeps good shares, lower-cases, drops bad ones and duplicates, and lets writer win", () => {
    expect(cleanShares([
      { email: "A@x.com", role: "reader" }, { email: "a@x.com", role: "writer" },
      { email: "nope", role: "reader" }, { email: "b@x.com", role: "owner" }, "junk", null,
    ])).toEqual([{ email: "a@x.com", role: "writer" }]);
  });
  it("defaults to nobody and survives bad input", () => {
    expect(bookingSettings({}).calendarShares).toEqual([]);
    expect(bookingSettings({ calendarShares: "x" }).calendarShares).toEqual([]);
  });
});

import { customerCancelled, customerConfirmation, shopNotice, visitIcs } from "../src/bookingEmail";

describe("emails after the shop changes a visit", () => {
  const s = bookingSettings({ enabled: true, phone: "(908) 527-8860", notifyEmail: "shop@example.com" });
  const b = { firstName: "Ana", lastName: "Lopez", email: "ana@example.com", phone: "(908) 555-0123", street: "1 Main St", city: "Union", zip: "07083", projectType: "Mirror", details: "x", start: "2026-12-26T14:15:00Z" };
  it("says the visit moved", () => {
    const e = customerConfirmation({ id: "abc", storeName: "Leal", s, b, variant: "moved", sequence: 7 });
    expect(e.subject).toMatch(/^Your visit moved/);
    expect(e.text).toMatch(/new time/i);
    expect(atob(e.attachments![0].Content)).toContain("SEQUENCE:7");
  });
  it("keeps the normal confirmation unchanged", () => expect(customerConfirmation({ id: "abc", storeName: "Leal", s, b }).subject).toMatch(/^You're booked/));
  it("cancels the calendar entry too", () => {
    const e = customerCancelled({ id: "abc", storeName: "Leal", s, firstName: "Ana", email: "ana@example.com", startIso: b.start, address: "1 Main St", bookUrl: "https://x.test/book/leal", sequence: 3 });
    expect(e.subject).toMatch(/^Visit cancelled/);
    expect(e.html).toContain("https://x.test/book/leal");
    const ics = atob(e.attachments![0].Content);
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
  });
  it("no longer says the visit goes on a Clover calendar", () =>
    expect(shopNotice({ storeName: "Leal", s, b, photos: 0, appUrl: "https://x.test/visits" })!.html).not.toMatch(/Clover/));
  it("plain ics is a normal publish", () => expect(visitIcs({ id: "a", startIso: b.start, minutes: 30, storeName: "L", address: "x", phone: null })).toContain("METHOD:PUBLISH"));
});

import { cleanCalendarIds } from "../src/booking";
describe("busyCalendars", () => {
  it("keeps valid calendar ids once, lower-cased", () => expect(cleanCalendarIds([" Felix@LealGlassCo.com ", "felix@lealglassco.com", "nope", 5])).toEqual(["felix@lealglassco.com"]));
  it("is empty when missing", () => expect(bookingSettings({ enabled: true }).busyCalendars).toEqual([]));
  it("is read from the store's settings", () => expect(bookingSettings({ busyCalendars: ["a@b.co"] }).busyCalendars).toEqual(["a@b.co"]));
});
