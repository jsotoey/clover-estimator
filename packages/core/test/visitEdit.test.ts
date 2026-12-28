import { describe, expect, it } from "vitest";
import { changedFields, cleanVisitFields, visitDetailsUpdated, type VisitFields } from "../src/visitEdit";

const base: VisitFields = { firstName: "Maria", lastName: "Lopez", email: "m@example.com", phone: "(908) 555-1212", street: "12 Oak St", unit: "", city: "Union", zip: "07083", projectType: "Mirror", details: "" };

describe("visit edits", () => {
  it("accepts good details and trims them", () => {
    const r = cleanVisitFields({ ...base, firstName: "  Marie " });
    expect(r).toMatchObject({ ok: true, f: { firstName: "Marie" } });
  });
  it("rejects a bad email, short phone and empty required fields", () => {
    expect(cleanVisitFields({ ...base, email: "nope" })).toMatchObject({ ok: false });
    expect(cleanVisitFields({ ...base, phone: "555" })).toMatchObject({ ok: false });
    expect(cleanVisitFields({ ...base, street: " " })).toMatchObject({ ok: false });
    expect(cleanVisitFields(null)).toMatchObject({ ok: false });
  });
  it("lists only what changed, old and new", () => {
    const c = changedFields(base, { ...base, phone: "(908) 555-9999", unit: "2B" });
    expect(c.map((x) => x.key)).toEqual(["phone", "unit"]);
    expect(c[1]).toMatchObject({ from: "(empty)", to: "2B" });
    expect(changedFields(base, { ...base })).toEqual([]);
  });
  it("emails what changed, plain words, no em dashes, escaped", () => {
    const e = visitDetailsUpdated({ storeName: "Leal Glass & Mirror", firstName: "Maria", email: "m@example.com", whenLabel: "Tuesday, January 5 at 9:00 AM", changes: [{ label: "Phone", from: "(908) 555-1212", to: "(908) 555-9999" }], phone: "(908) 527-8860" });
    expect(e.text).toContain("Phone: (908) 555-1212 -> (908) 555-9999");
    expect(e.html).toContain("Leal Glass &amp; Mirror");
    expect(e.text + e.html).not.toMatch(/\u2014/);
  });
});
