import { describe, expect, it } from "vitest";
import { planChange } from "../lib/calPlan";
import { senderFor } from "../lib/mail";

const t0 = Date.parse("2026-12-26T14:00:00Z"); // 9:00 AM Eastern
const NOW = Date.parse("2026-12-24T17:00:00Z");
const book = { status: "booked", startsAt: t0, minutes: 30 };
const ev = (startMs: number, mins: number, status = "confirmed") => ({
  status, start: { dateTime: new Date(startMs).toISOString() }, end: { dateTime: new Date(startMs + mins * 60_000).toISOString() },
});

describe("planChange", () => {
  it("ignores an event that matches the booking", () => expect(planChange(book, ev(t0, 30), NOW)).toEqual({ action: "none" }));
  it("moves the booking when the office drags the visit", () =>
    expect(planChange(book, ev(t0 + 15 * 60_000, 30), NOW)).toEqual({ action: "move", startsAt: t0 + 15 * 60_000, minutes: 30 }));
  it("keeps the new length when a move also changes it", () =>
    expect(planChange(book, ev(t0 + 30 * 60_000, 75), NOW)).toEqual({ action: "move", startsAt: t0 + 30 * 60_000, minutes: 75 }));
  it("cancels when the event is deleted", () => expect(planChange(book, { status: "cancelled" }, NOW)).toEqual({ action: "cancel" }));
  it("resizes quietly when only the length changes", () => expect(planChange(book, ev(t0, 45), NOW)).toEqual({ action: "resize", minutes: 45 }));
  it("does nothing for an already cancelled booking", () => expect(planChange({ ...book, status: "cancelled" }, ev(t0 + 3600_000, 30), NOW)).toEqual({ action: "none" }));
  it("does nothing when a past visit is deleted", () => expect(planChange({ ...book, startsAt: NOW - 3 * 3600_000 }, { status: "cancelled" }, NOW)).toEqual({ action: "none" }));
  it("ignores all-day entries", () => expect(planChange(book, { status: "confirmed", start: { date: "2026-12-26" }, end: { date: "2026-12-27" } }, NOW)).toEqual({ action: "none" }));
  it("keeps the booking's length when the event's is silly", () =>
    expect(planChange(book, ev(t0 + 60_000 * 20, 2000), NOW)).toEqual({ action: "move", startsAt: t0 + 20 * 60_000, minutes: 30 }));
});

describe("senderFor", () => {
  const env = '"Leal Glass & Mirror <bookings@getfixro.com>"';
  it("names the sender after the store on the app's address", () => expect(senderFor("Fixro Test", null, env)).toBe("Fixro Test <bookings@getfixro.com>"));
  it("uses a store's own sender when it has one", () => expect(senderFor("Leal", "Leal Glass <bookings@lealglassco.com>", env)).toBe("Leal Glass <bookings@lealglassco.com>"));
  it("handles a bare address", () => expect(senderFor("Acme", null, "hello@getfixro.com")).toBe("Acme <hello@getfixro.com>"));
  it("is null with nothing configured", () => expect(senderFor("Acme", null, undefined)).toBeNull());
  it("strips characters that could break the header", () => expect(senderFor('A"cme <x>\n', null, "hello@getfixro.com")).toBe("Acme x <hello@getfixro.com>"));
});
