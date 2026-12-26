import { describe, it, expect } from "vitest";
import { callAlertHtml, callAlertSubject, callAlertText } from "../lib/callAlertEmail";

const base = { storeName: "Leal Glass & Mirror", name: "Mike <b>Hawkshaj", phone: "2039966292", email: "", question: "Broken window", urgent: true, link: "https://x.test/calls" };

describe("call alert email", () => {
  it("puts sirens on an urgent one", () => {
    expect(callAlertSubject(base)).toContain("🚨");
    expect(callAlertHtml(base)).toContain("CALL THEM BACK NOW");
    expect(callAlertText(base)).toContain("🚨");
  });
  it("is calmer when not urgent, and escapes what callers say", () => {
    expect(callAlertSubject({ ...base, urgent: false })).toContain("📞");
    const h = callAlertHtml({ ...base, urgent: false });
    expect(h).not.toContain("CALL THEM BACK NOW");
    expect(h).not.toContain("<b>Hawkshaj");
    expect(h).toContain("tel:2039966292");
  });
  it("leaves out the Calls button when there is no link", () => {
    expect(callAlertHtml({ ...base, link: null })).not.toContain("Open Calls");
  });
});

import { staffOrigin } from "../lib/origin";
describe("staff app address", () => {
  it("uses STAFF_APP_ORIGIN when set, so email links open where the phone app lives", () => {
    process.env.STAFF_APP_ORIGIN = "https://app.test/";
    expect(staffOrigin()).toBe("https://app.test");
    delete process.env.STAFF_APP_ORIGIN;
  });
});
