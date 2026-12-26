import { describe, it, expect, vi } from "vitest";

const rows: Record<string, unknown[]> = { subs: [], keys: [] };
vi.mock("../lib/db", () => ({ db: () => ({ query: async (q: string) => {
  if (/FROM push_subs/.test(q)) return { rows: rows.subs };
  if (/FROM push_keys/.test(q)) return { rows: rows.keys };
  return { rows: [] };
} }) }));

import { pushToStore } from "../lib/push";

describe("phone alerts", () => {
  it("does nothing, quietly, when no phone has alerts on", async () => {
    rows.subs = [];
    expect(await pushToStore(1, { title: "x", body: "y" })).toEqual({ sent: 0, removed: 0 });
  });
});
