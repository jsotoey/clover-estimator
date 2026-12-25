import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { retellSignatureOk } from "../lib/calls";

const sign = (body: string, key: string, ts: number) => `v=${ts},d=${createHmac("sha256", key).update(body + ts).digest("hex")}`;

describe("Retell webhook signature", () => {
  const now = 1_800_000_000_000;
  const body = JSON.stringify({ event: "call_ended", call: { call_id: "abc" } });
  it("accepts a good signature", () => expect(retellSignatureOk(body, "key_123", sign(body, "key_123", now), now)).toBe(true));
  it("rejects the wrong key", () => expect(retellSignatureOk(body, "key_123", sign(body, "other", now), now)).toBe(false));
  it("rejects a changed body", () => expect(retellSignatureOk(body + " ", "key_123", sign(body, "key_123", now), now)).toBe(false));
  it("rejects an old timestamp", () => expect(retellSignatureOk(body, "key_123", sign(body, "key_123", now - 6 * 60_000), now)).toBe(false));
  it("rejects missing key, missing header or junk", () => {
    expect(retellSignatureOk(body, "", sign(body, "key_123", now), now)).toBe(false);
    expect(retellSignatureOk(body, "key_123", null, now)).toBe(false);
    expect(retellSignatureOk(body, "key_123", "nonsense", now)).toBe(false);
  });
});
