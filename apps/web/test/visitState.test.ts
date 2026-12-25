import { describe, expect, it } from "vitest";
import { visitState } from "../lib/visitState";

const at = (iso: string) => Date.parse(iso);
const v = { starts_at: "2026-12-02T15:00:00Z", minutes: 30, status: "booked" };
describe("visit state", () => {
  it("upcoming, now, then asks how it went", () => {
    expect(visitState(v, at("2026-12-02T14:00:00Z")).label).toBe("On Clover calendar");
    expect(visitState(v, at("2026-12-02T15:10:00Z")).label).toBe("Happening now");
    expect(visitState(v, at("2026-12-02T20:00:00Z"))).toMatchObject({ label: "How did it go?", needsYou: true });
  });
  it("an answer or an estimate replaces the question", () => {
    const later = at("2026-12-02T20:00:00Z");
    expect(visitState({ ...v, outcome: "done" }, later).label).toBe("Visited");
    expect(visitState({ ...v, outcome: "no_show" }, later).label).toBe("No-show");
    expect(visitState({ ...v, estimate_status: "drafting" }, later)).toMatchObject({ label: "Estimate started", needsYou: true });
    expect(visitState({ ...v, estimate_status: "sent" }, later)).toMatchObject({ label: "Estimate sent", needsYou: false });
    expect(visitState({ ...v, estimate_status: "sent", estimate_accepted: true }, later).label).toBe("Estimate accepted");
  });
  it("cancelled stays cancelled", () => {
    expect(visitState({ ...v, status: "cancelled" }, at("2026-12-02T20:00:00Z")).needsYou).toBe(false);
  });
});

describe("wording for Google-calendar stores", () => {
  it("never says Clover", () => {
    const v = { starts_at: "2026-12-02T15:00:00Z", minutes: 30, status: "booked" };
    expect(visitState(v, Date.parse("2026-12-02T14:00:00Z"), "google").label).toBe("On your calendar");
    expect(visitState({ ...v, status: "failed" }, Date.parse("2026-12-02T14:00:00Z"), "google").label).toBe("Not on your calendar");
  });
});

