import { describe, expect, it } from "vitest";
import { whatsNext } from "../lib/expect";

const base = { name: "Peter", accepted: true, installsOn: true, everyMinutes: 0.5 };

describe("whatsNext", () => {
  it("before acceptance: customer moves, you do nothing, with the expiry", () => {
    const r = whatsNext({ ...base, accepted: false, expires: "Jan 23" })!;
    expect(r.items.map((i) => i.who)).toEqual(["customer", "app", "you"]);
    expect(r.items[0].text).toContain("Jan 23");
    expect(r.items[2].text).toMatch(/Nothing to do/);
  });
  it("deposit sent: says tips are possible and that the app marks it paid", () => {
    const r = whatsNext({ ...base, deposit: { status: "sent", amount: "$10,662.50" }, balance: { status: "waiting", amount: "$10,662.50" } })!;
    expect(r.items[0].text).toMatch(/tip/);
    expect(r.items[1].text).toMatch(/30 seconds/);
    expect(r.items[2].text).toMatch(/Deposit paid/);
  });
  it("accepted, deposit not sent: you send it", () => {
    const r = whatsNext({ ...base, deposit: { status: "waiting", amount: "$10,662.50" } })!;
    expect(r.items[0]).toMatchObject({ who: "you" });
  });
  it("deposit paid with a tip is reported, and the install gets booked", () => {
    const r = whatsNext({ ...base, deposit: { status: "paid", amount: "$10,662.50", paidAmount: "$12,261.88", tip: "$1,599.38" }, install: null, balance: { status: "waiting", amount: "$10,662.50" } })!;
    expect(r.items[0].text).toContain("$12,261.88");
    expect(r.items[0].text).toContain("$1,599.38 tip");
    expect(r.items[1].text).toMatch(/Booking the install/);
  });
  it("install penciled in with materials ordered", () => {
    const r = whatsNext({ ...base, deposit: { status: "paid", amount: "$1" }, install: { status: "tentative", date: "Fri, Jan 15", materials: "ordered" }, balance: { status: "waiting", amount: "$2" } })!;
    expect(r.items.some((i) => /Materials in/.test(i.text))).toBe(true);
    expect(r.items.some((i) => /Send balance/.test(i.text))).toBe(true);
  });
  it("balance sent, then all done", () => {
    expect(whatsNext({ ...base, deposit: { status: "paid", amount: "$1" }, install: { status: "confirmed", date: "x", materials: "arrived" }, balance: { status: "sent", amount: "$2" } })!.items[0].who).toBe("customer");
    expect(whatsNext({ ...base, deposit: { status: "paid", amount: "$1" }, balance: { status: "paid", amount: "$2" } })!.title).toBe("All done");
  });
  it("estimates with no deposit step", () => {
    const r = whatsNext({ ...base, installsOn: false, deposit: null, balance: { status: "waiting", amount: "$500" } })!;
    expect(r.items.some((i) => /Send balance/.test(i.text))).toBe(true);
  });
});
