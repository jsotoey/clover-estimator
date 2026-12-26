import { describe, expect, it } from "vitest";
import { bookingSettings, customerConfirmation, shopNotice, visitIcs, signatureText, shopChangeNotice, changeWindow, visitFollowUpNotice } from "../src";

const s = bookingSettings({ enabled: true, minutes: 30, phone: "(908) 527-8860", notifyEmail: "shop@example.com" });
const b = {
  firstName: "Jon", lastName: "Soto", email: "jon@example.com", phone: "917-328-3255",
  street: "130 North Avenue", city: "Hillside", zip: "07205", projectType: "Mirror",
  details: "Bathroom mirror <36x48>\nwith lights", start: "2026-11-26T13:15:00.000Z",
};

describe("booking emails", () => {
  it("customer confirmation has the date, time, address, change line and a calendar file", () => {
    const e = customerConfirmation({ id: "abc", storeName: "Leal Glass & Mirror", s, b, now: Date.parse("2026-11-23T16:00:00Z") });
    expect(e.to).toBe("jon@example.com");
    expect(e.replyTo).toBe("shop@example.com");
    expect(e.subject).toBe("You're booked: November 26 at 8:15 AM with Leal Glass & Mirror");
    expect(e.text).toContain("When: Thursday, November 26 at 8:15 AM (about 30 minutes)");
    expect(e.text).toContain("Where: 130 North Avenue, Hillside 07205");
    expect(e.text).toContain("Call or text (908) 527-8860");
    expect(e.html).toContain("Leal Glass &amp; Mirror");
    const ics = atob(e.attachments![0].Content);
    expect(ics).toContain("DTSTART:20261126T131500Z");
    expect(ics).toContain("DTEND:20261126T134500Z");
    expect(ics).toContain("LOCATION:130 North Avenue\\, Hillside 07205");
  });
  it("confirmation invites photos and details on the private visit link, but not on a moved-time email", () => {
    const url = "https://app.example/manage/abc";
    const e = customerConfirmation({ id: "abc", storeName: "Leal", s, b, manageUrl: url });
    expect(e.text).toContain(`Add photos or details about the job here: ${url}`);
    expect(e.html).toContain("Add photos or details about the job");
    expect(customerConfirmation({ id: "abc", storeName: "Leal", s, b, manageUrl: url, variant: "moved" }).text).not.toContain("Add photos or details");
    expect(customerConfirmation({ id: "abc", storeName: "Leal", s, b }).text).not.toContain("Add photos or details");
  });
  it("shop notice escapes the customer's text and links the app", () => {
    const e = shopNotice({ storeName: "Leal Glass", s, b, photos: 2, appUrl: "https://app.example/visits" })!;
    expect(e.to).toBe("shop@example.com");
    expect(e.replyTo).toBe("jon@example.com");
    expect(e.html).toContain("&lt;36x48&gt;<br>with lights");
    expect(e.html).toContain("Open in the app (2 photos)");
  });
  it("no shop email when the store didn't set one", () => {
    expect(shopNotice({ storeName: "X", s: bookingSettings({}), b, photos: 0, appUrl: "u" })).toBeNull();
  });
  it("calendar lines stay short", () => {
    const ics = visitIcs({ id: "x", startIso: b.start, minutes: 30, storeName: "A".repeat(200), address: "a", phone: null });
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });
});

describe("calendar links", () => {
  it("Google and Outlook get the right start, end and place", async () => {
    const { calendarLinks } = await import("../src");
    const l = calendarLinks({ startIso: "2026-11-26T13:15:00.000Z", minutes: 30, title: "Leal: free measure", address: "130 North Ave, Hillside 07205", details: "x" });
    expect(l.google).toContain("dates=20261126T131500Z%2F20261126T134500Z");
    expect(l.google).toContain("location=130+North+Ave%2C+Hillside+07205");
    expect(l.outlook).toContain("startdt=2026-11-26T13%3A15%3A00Z");
    expect(l.outlook).toContain("enddt=2026-11-26T13%3A45%3A00Z");
  });
});

describe("self-serve changes, signature and links", () => {
  const s = bookingSettings({ phone: "(908) 527-8860", notifyEmail: "o@x.com", signature: "Felix\nLeal Glass & Mirror\n(908) 527-8860", websiteUrl: "https://lealglassco.com", changeHours: 24 });
  const b = { firstName: "Pat", lastName: "Q", email: "p@x.com", phone: "9085550101", street: "1 Main St", city: "Hillside", zip: "07205", projectType: "Mirror", details: "x", start: "2027-01-05T15:00:00.000Z" };
  const url = "https://app.example/manage/11111111-1111-1111-1111-111111111111";

  it("confirmation carries the manage link, the 24-hour rule, the signature and the website", () => {
    const e = customerConfirmation({ id: "11111111-1111-1111-1111-111111111111", storeName: "Leal", s, b, manageUrl: url });
    expect(e.text).toContain(url);
    expect(e.text).toMatch(/up to 24 hours before/);
    expect(e.text).toMatch(/Within 24 hours, please call or text \(908\) 527-8860/);
    expect(e.text).toContain("Felix\nLeal Glass & Mirror");
    expect(e.html).toContain("lealglassco.com");
    const ics = atob(e.attachments![0].Content);
    expect(ics.replace(/\r\n /g, "")).toContain(`URL:${url}`);
    expect(ics.replace(/\r\n /g, "")).toMatch(/Cancel or reschedule/);
  });
  it("without a manage link it still says call or text", () => {
    const e = customerConfirmation({ id: "i", storeName: "Leal", s, b });
    expect(e.text).toMatch(/Call or text \(908\) 527-8860/);
    expect(e.text).not.toContain("manage");
  });
  it("calendar buttons link back to the manage page", () => {
    const e = customerConfirmation({ id: "i", storeName: "Leal", s, b, manageUrl: url });
    expect(decodeURIComponent(e.text)).toContain("manage/11111111");
  });
  it("falls back to the store name when there is no signature", () => {
    expect(signatureText({ signature: null }, "Leal")).toBe("Leal");
  });
  it("tells the shop when a customer changed a visit", () => {
    const n = shopChangeNotice({ storeName: "Leal", s, who: "Pat Q", phone: "9085550101", kind: "moved", oldStart: b.start, newStart: "2027-01-06T15:00:00.000Z", appUrl: "https://app/visits" })!;
    expect(n.subject).toMatch(/Pat Q moved their visit/);
    expect(n.text).toMatch(/Was:.*\nNow:/);
    expect(shopChangeNotice({ storeName: "Leal", s: bookingSettings({}), who: "x", phone: "1", kind: "cancelled", oldStart: b.start, appUrl: "" })).toBeNull();
  });
});

describe("changeWindow and the new settings", () => {
  it("allows changes until changeHours before, then asks them to call", () => {
    const start = Date.parse("2027-01-05T15:00:00Z");
    expect(changeWindow(start, start - 25 * 3600_000, 24).selfServe).toBe(true);
    expect(changeWindow(start, start - 24 * 3600_000, 24).selfServe).toBe(true);
    expect(changeWindow(start, start - 23 * 3600_000, 24).selfServe).toBe(false);
    expect(changeWindow(start, start + 1000, 24).selfServe).toBe(false);
    expect(changeWindow(start, start - 1000, 0).selfServe).toBe(true);
  });
  it("cleans signature, hours and website", () => {
    expect(bookingSettings({ signature: "  hi\r\nthere  ", changeHours: 9999, websiteUrl: "http://no" })).toMatchObject({ signature: "hi\nthere", changeHours: 168, websiteUrl: null });
    expect(bookingSettings({}).changeHours).toBe(24);
    expect(bookingSettings({ signature: "x".repeat(900) }).signature).toHaveLength(500);
  });
});

describe("visitFollowUpNotice", () => {
  const base = { storeName: "Leal", who: "Rosa T", phone: "9085550101", address: "1 Main St, Union 07083", projectType: "Mirror", startIso: "2027-01-06T15:00:00.000Z", startUrl: "https://app/new?visit=abc" };
  it("asks the shop how it went and links to the estimate", () => {
    const n = visitFollowUpNotice({ ...base, s: bookingSettings({ notifyEmail: "shop@x.com" }) })!;
    expect(n.to).toBe("shop@x.com");
    expect(n.subject).toContain("Rosa T");
    expect(n.text).toContain("https://app/new?visit=abc");
  });
  it("sends nothing without a shop email", () => {
    expect(visitFollowUpNotice({ ...base, s: bookingSettings({}) })).toBeNull();
  });
});

import { callMinutes, usageOf, secondsFromCall, callUsageNotice, callReceivedNotice } from "../src";
describe("call minutes and usage", () => {
  it("counts started minutes", () => {
    expect(callMinutes(0)).toBe(0);
    expect(callMinutes(1)).toBe(1);
    expect(callMinutes(60)).toBe(1);
    expect(callMinutes(61)).toBe(2);
  });
  it("warns at 80% and flags over", () => {
    expect(usageOf(100, 300).level).toBe("ok");
    expect(usageOf(240, 300).level).toBe("warn");
    expect(usageOf(300, 300).level).toBe("over");
    expect(usageOf(120, 300).left).toBe(180);
  });
  it("reads seconds from Retell's call", () => {
    expect(secondsFromCall({ duration_ms: 90_400 })).toBe(90);
    expect(secondsFromCall({ start_timestamp: 1000, end_timestamp: 61_000 })).toBe(60);
    expect(secondsFromCall({})).toBe(0);
  });
  it("words the 80% email and skips it without a shop email", () => {
    const n = callUsageNotice({ storeName: "Leal", s: bookingSettings({ notifyEmail: "shop@x.com" }), used: 240, plan: 300, level: "warn", appUrl: "https://app/calls" })!;
    expect(n.subject).toContain("80%");
    expect(n.text).toContain("240 of 300");
    expect(callUsageNotice({ storeName: "Leal", s: bookingSettings({}), used: 1, plan: 300, level: "warn", appUrl: "" })).toBeNull();
  });
  it("thanks the caller and says what happens next", () => {
    const e = callReceivedNotice({ storeName: "Leal", s: bookingSettings({ phone: "(908) 555-0100" }), name: "John Soto", email: "j@x.com", question: "Glass railing question", urgent: false });
    expect(e.to).toBe("j@x.com");
    expect(e.subject).toBe("We got your message");
    expect(e.text).toContain("Hi John,");
    expect(e.text).toContain("next business day");
    expect(e.text).toContain("(908) 555-0100");
    expect(callReceivedNotice({ storeName: "Leal", s: bookingSettings({}), name: "", email: "j@x.com", question: "q", urgent: true }).text).toContain("as soon as we can");
  });
});
