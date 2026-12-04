import { describe, expect, it } from "vitest";
import { AUTO_RETRY_MS, autoAllowed, loginState, passwordTag } from "../src/liveLogin";
import { sleptMinutes } from "../src/sleep";

describe("auto sign-in", () => {
  it("reads the login page", () => {
    expect(loginState("/dashboard", "", false)).toBe("in");
    expect(loginState("/appointments/calendar", "", false)).toBe("wait"); // not in the signed-in list: keep waiting
    expect(loginState("/estimates", "", false)).toBe("in");
    expect(loginState("/login", "Enter the verification code we sent", false)).toBe("code");
    expect(loginState("/login", "Email Password Log in", true)).toBe("robot_check");
    expect(loginState("/login", "Incorrect email or password", false)).toBe("wrong_password");
    expect(loginState("/login", "Loading", false)).toBe("wait");
    expect(loginState("/login", "You have 3 more login attempts before we restrict your access for security reasons.", false)).toBe("wrong_password");
  });
  it("tries at most once per window", () => {
    expect(autoAllowed(undefined)).toBe(true);
    expect(autoAllowed(1_000, 1_000 + AUTO_RETRY_MS - 1)).toBe(false);
    expect(autoAllowed(1_000, 1_000 + AUTO_RETRY_MS)).toBe(true);
  });
});

describe("sleep detection", () => {
  it("only counts gaps longer than expected", () => {
    expect(sleptMinutes(0, 2_000, 15 * 60_000)).toBe(0);
    expect(sleptMinutes(0, 14 * 60_000, 15 * 60_000)).toBe(0);
    expect(sleptMinutes(0, 18 * 3600_000, 15 * 60_000)).toBe(1080);
  });
});

describe("password tag", () => {
  it("tells passwords apart without storing them", () => {
    expect(passwordTag("a")).toHaveLength(12);
    expect(passwordTag("a")).not.toBe(passwordTag("b"));
    expect(passwordTag("a")).not.toContain("a".repeat(2));
  });
});
