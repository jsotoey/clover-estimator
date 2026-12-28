import { describe, expect, it } from "vitest";
import { cloverDaysLeft, senderDomain, setupSteps, setupSummary, type SetupFacts } from "../src/setupSteps";

const NOW = new Date("2026-12-28T12:00:00Z").getTime();
const base = (): SetupFacts => ({
  now: NOW,
  clover: { botEmail: "bot+estimator@example.com", paused: false, signedInAt: "2026-12-26T12:00:00Z", signedInOk: true, storeOk: true },
  details: { name: "Fixro Test", depositPercent: 50, hasPin: true, notifyEmail: "shop@example.com" },
  calendar: { googleReady: true, calendarId: "cal@group.calendar.google.com", shares: [{ email: "shop@example.com", role: "reader" }], watching: true, busyCount: 0, reachable: true },
  booking: { enabled: true, slug: "fixro-test", openDays: 6, minutes: 30, bufferMinutes: 45, noticeHours: 24, maxDays: 14 },
  email: { configured: true, from: null, domain: null, domainStatus: "not_checked" },
  phone: { assistant: true, agentId: "agent_1", keySet: true, calls: 3 },
  live: { booking: true, phone: true, returning: true },
});
const by = (f: SetupFacts, id: string) => setupSteps(f).find((s) => s.id === id)!;

describe("cloverDaysLeft", () => {
  it("counts down from a 14 day sign-in", () => {
    expect(cloverDaysLeft("2026-12-26T12:00:00Z", NOW)).toBe(12);
    expect(cloverDaysLeft("2026-12-14T12:00:00Z", NOW)).toBe(0);
    expect(cloverDaysLeft(null, NOW)).toBeNull();
    expect(cloverDaysLeft("nonsense", NOW)).toBeNull();
  });
});

describe("setupSteps", () => {
  it("returns the eight steps in order", () => {
    expect(setupSteps(base()).map((s) => s.id)).toEqual(["clover", "details", "calendar", "booking", "email", "phone", "checks", "live"]);
  });

  it("a fully set up store is ready all the way to go live", () => {
    const steps = setupSteps(base());
    expect(steps.map((s) => s.status)).toEqual(Array(8).fill("ready"));
    expect(setupSummary(steps)).toEqual({ ready: 8, total: 8, next: null });
  });

  it("warns when the Clover sign-in is about to run out", () => {
    const f = base(); f.clover.signedInAt = "2026-12-16T12:00:00Z"; // 2 days left
    const c = by(f, "clover");
    expect(c.status).toBe("attn");
    expect(c.sum).toBe("Sign-in runs out in 2 days");
    expect(c.actions[0].primary).toBe(true);
  });

  it("says never signed in when there is no sign-in", () => {
    const f = base(); f.clover.signedInAt = null;
    expect(by(f, "clover").status).toBe("todo");
    expect(by(f, "clover").sum).toBe("Not signed in yet");
  });

  it("a store with no calendar needs one created", () => {
    const f = base(); f.calendar.calendarId = null; f.calendar.shares = []; f.calendar.watching = false; f.calendar.reachable = null;
    const c = by(f, "calendar");
    expect(c.status).toBe("todo");
    expect(c.actions[0]).toMatchObject({ label: "Create the booking calendar", primary: true, key: "calendar_create" });
  });

  it("flags a server without Google credentials instead of offering a button that fails", () => {
    const f = base(); f.calendar.googleReady = false; f.calendar.calendarId = null;
    const c = by(f, "calendar");
    expect(c.status).toBe("attn");
    expect(c.actions[0].primary).toBe(false);
  });

  it("a calendar nobody can reach is a problem", () => {
    const f = base(); f.calendar.reachable = false;
    expect(by(f, "calendar").status).toBe("attn");
  });

  it("a shop's own sender address needs a verified domain", () => {
    const f = base(); f.email.from = "Shop <bookings@shop.com>"; f.email.domainStatus = "pending";
    expect(by(f, "email").status).toBe("attn");
    f.email.domainStatus = "verified";
    expect(by(f, "email").status).toBe("ready");
  });

  it("email that is not set up on the server is flagged", () => {
    const f = base(); f.email.configured = false;
    expect(by(f, "email").status).toBe("attn");
  });

  it("go live stays locked until the earlier steps are ready", () => {
    const f = base(); f.calendar.calendarId = null; f.calendar.reachable = null; f.live = { booking: false, phone: false, returning: false };
    const live = by(f, "live");
    expect(live.status).toBe("wait");
    expect(live.sum).toBe("Locked until steps 1 to 7 are ready");
  });

  it("go live counts the switches that are on", () => {
    const f = base(); f.live = { booking: true, phone: false, returning: false };
    expect(by(f, "live").sum).toBe("1 of 3 switches on");
  });

  it("never marks the by-hand items as done", () => {
    const steps = setupSteps(base());
    expect(steps.find((s) => s.id === "phone")!.subs.filter((u) => /voice call|Buy the number|forwarding/.test(u.t)).every((u) => !u.done)).toBe(true);
    expect(steps.find((s) => s.id === "checks")!.subs.filter((u) => /by hand|voice check/.test(u.t)).every((u) => !u.done)).toBe(true);
  });

  it("customer-facing words have no em dashes", () => {
    for (const s of setupSteps(base())) expect(JSON.stringify(s)).not.toContain("\u2014");
  });
});

describe("senderDomain", () => {
  it("reads the domain from a sender", () => {
    expect(senderDomain("Leal Glass & Mirror <bookings@lealglassco.com>")).toBe("lealglassco.com");
    expect(senderDomain("bookings@Shop.com")).toBe("shop.com");
    expect(senderDomain(null)).toBeNull();
  });
});
