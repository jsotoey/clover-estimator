import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: () => ({}) }));
import { botStatus, minutesAgo, STALE_MS } from "@/lib/botWatch";

describe("bot watch", () => {
  const now = Date.parse("2026-12-03T23:00:00Z");
  it("is down only after the bot stops checking in", () => {
    expect(botStatus({ seenAt: null, signingIn: false }, now)).toBe("unknown");
    expect(botStatus({ seenAt: new Date(now - 60_000).toISOString(), signingIn: false }, now)).toBe("up");
    expect(botStatus({ seenAt: new Date(now - STALE_MS - 1).toISOString(), signingIn: false }, now)).toBe("down");
    expect(botStatus({ seenAt: new Date(now - 3 * STALE_MS).toISOString(), signingIn: true }, now)).toBe("up");
  });
  it("counts minutes", () => {
    expect(minutesAgo(new Date(now - 18 * 60_000).toISOString(), now)).toBe(18);
  });
});
