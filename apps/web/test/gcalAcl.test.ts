import { describe, expect, it } from "vitest";
import { aclBody } from "../lib/gcal";

describe("aclBody", () => {
  it("shares with a person at the given role, lower-cased and trimmed", () => {
    expect(aclBody({ email: " Felix@LealGlassCo.com ", role: "writer" })).toEqual({ role: "writer", scope: { type: "user", value: "felix@lealglassco.com" } });
  });
  it("can be view-only", () => {
    expect(aclBody({ email: "hello@getfixro.com", role: "reader" }).role).toBe("reader");
  });
});
