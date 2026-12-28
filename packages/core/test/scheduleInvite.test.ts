import { describe, expect, it } from "vitest";
import { scheduleInvite, niceDate } from "../src/scheduleInvite";

describe("schedule invite email", () => {
  const e = scheduleInvite({ storeName: "Leal Glass & Mirror", firstName: "Maria", email: " maria@example.com ", earliest: "2027-01-18", url: "https://app.example.com/schedule/abc", phone: "(908) 527-8860" });
  it("names the earliest date and the link, and promises nothing faster", () => {
    expect(niceDate("2027-01-18")).toBe("Monday, January 18");
    expect(e.to).toBe("maria@example.com");
    expect(e.text).toContain("Monday, January 18");
    expect(e.text).toContain("https://app.example.com/schedule/abc");
    expect(e.text).toMatch(/If we can get them sooner, we'll let you know/);
    expect(e.text + e.html).not.toMatch(/\u2014/); // no em dashes
  });
  it("escapes the store name in the html", () => {
    expect(e.html).toContain("Leal Glass &amp; Mirror");
  });
});
