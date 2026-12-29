import { describe, expect, it } from "vitest";
import { bookingSettings, jobPhrase, reviewRequestEmail, REVIEWS_SQL, MERCHANTS_SQL } from "../src";

const base = (o: object = {}) => bookingSettings({ reviewUrl: "https://g.page/r/abc/review", notifyEmail: "shop@x.com", ...o });
describe("google review request", () => {
  it("settings keep only an https review link and default auto off", () => {
    expect(bookingSettings({}).reviewUrl).toBeNull();
    expect(bookingSettings({ reviewUrl: "http://g.page/x.y" }).reviewUrl).toBeNull();
    expect(bookingSettings({ reviewUrl: "javascript:alert(1)" }).reviewUrl).toBeNull();
    expect(bookingSettings({}).reviewAuto).toBe(false);
    expect(base({ reviewAuto: true }).reviewAuto).toBe(true);
  });
  it("email carries the link, the first name and the store name", () => {
    const e = reviewRequestEmail({ storeName: "Leal Glass & Mirror", s: base(), to: "maria@x.com", firstName: "Maria" })!;
    expect(e.to).toBe("maria@x.com");
    expect(e.text).toContain("https://g.page/r/abc/review");
    expect(e.text).toContain("Hi Maria,");
    expect(e.subject).toContain("Leal Glass & Mirror");
    expect(e.html).toContain("Leave a Google review");
  });
  it("mentions the job only when it reads cleanly", () => {
    expect(jobPhrase([{ description: 'Frameless shower door, 3/8" clear glass, 60" wide' }])).toBe("frameless shower door");
    expect(jobPhrase([{ description: "Mirror" }, { description: "Delivery" }])).toBe("");
    expect(jobPhrase([{ description: "Glass 3/8 in tempered" }])).toBe("");
    expect(jobPhrase(null)).toBe("");
    const e = reviewRequestEmail({ storeName: "Leal", s: base(), to: "a@b.com", firstName: "Jon", job: "frameless shower door" })!;
    expect(e.text).toContain("Thanks for choosing Leal for your frameless shower door.");
    expect(reviewRequestEmail({ storeName: "Leal", s: base(), to: "a@b.com", firstName: "Jon" })!.text).toContain("Thanks for choosing Leal.");
  });
  it("sends nothing without a link or a real email", () => {
    expect(reviewRequestEmail({ storeName: "S", s: bookingSettings({}), to: "a@b.com", firstName: "A" })).toBeNull();
    expect(reviewRequestEmail({ storeName: "S", s: base(), to: "not-an-email", firstName: "A" })).toBeNull();
  });
  it("one request per job is enforced by the table", () => {
    expect(REVIEWS_SQL).toContain("estimate_id  uuid NOT NULL UNIQUE");
    expect(MERCHANTS_SQL).toContain("review_requests");
  });
});
