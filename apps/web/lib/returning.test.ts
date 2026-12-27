import { describe, expect, it } from "vitest";
import { codeMatches, grantValid, hashCode, makeGrant, newCode } from "./returning";

describe("returning grant and code", () => {
  it("codes are six digits and only the right one matches", () => {
    const c = newCode(); expect(c).toMatch(/^\d{6}$/);
    const h = hashCode(c, 1, "9085550123");
    expect(codeMatches(c, h, 1, "9085550123")).toBe(true);
    expect(codeMatches("000000" === c ? "000001" : "000000", h, 1, "9085550123")).toBe(false);
    expect(codeMatches(c, h, 2, "9085550123")).toBe(false);
  });
  it("a grant works for its own store and phone, expires, and can't be edited", () => {
    const now = Date.now(), g = makeGrant(1, "9085550123", now);
    expect(grantValid(g, 1, "9085550123", now + 1000)).toBe(true);
    expect(grantValid(g, 2, "9085550123", now + 1000)).toBe(false);
    expect(grantValid(g, 1, "9085550999", now + 1000)).toBe(false);
    expect(grantValid(g, 1, "9085550123", now + 16 * 60_000)).toBe(false);
    expect(grantValid(g.replace(/.$/, "x"), 1, "9085550123", now + 1000)).toBe(false);
  });
});
