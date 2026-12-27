import { describe, expect, it } from "vitest";
import { isCodeShape, maskEmail, returningCodeEmail, RETURNING_SQL, MERCHANTS_SQL } from "../src";

describe("returning-customer check", () => {
  it("masks the email so it is never shown in full", () => {
    expect(maskEmail("maria.santos@gmail.com")).toBe("m••••@gmail.com");
    expect(maskEmail("nope")).toBe("your email on file");
  });
  it("accepts only six digits", () => {
    expect(isCodeShape("123456")).toBe(true);
    expect(isCodeShape("12345")).toBe(false);
    expect(isCodeShape("12345a")).toBe(false);
    expect(isCodeShape(undefined)).toBe(false);
  });
  it("code email carries the code and the store name, and says nothing was shared", () => {
    const e = returningCodeEmail({ to: "a@b.com", storeName: "Leal Glass & Mirror", code: "042917" });
    expect(e.subject).toContain("042917");
    expect(e.text).toContain("Leal Glass & Mirror");
    expect(e.text).toContain("nothing was shared");
  });
  it("the table is part of the store migrations", () => { expect(MERCHANTS_SQL).toContain(RETURNING_SQL.trim().slice(0, 60)); });
});
