import { afterEach, describe, expect, it, vi } from "vitest";
import { alertTopicOk, closeAlert, openAlert } from "../src/alerts";

describe("alerts", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("needs a private-looking topic", () => {
    expect(alertTopicOk(undefined)).toBe(false);
    expect(alertTopicOk("short")).toBe(false);
    expect(alertTopicOk("fixro-bot-7f3k29xq")).toBe(true);
    expect(alertTopicOk("has spaces in it!!")).toBe(false);
  });
  it("sends once per open problem, and a fixed note only after an alert", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response("ok"));
    vi.stubGlobal("fetch", fetch);
    let open = false;
    const q = async (sql: string) => {
      if (sql.startsWith("INSERT")) { const n = open ? 0 : 1; open = true; return { rowCount: n }; }
      const n = open ? 1 : 0; open = false; return { rowCount: n };
    };
    const t = "fixro-bot-7f3k29xq";
    expect(await closeAlert(q, t, "k", { title: "ok", message: "fine" })).toBe(false);
    expect(await openAlert(q, t, "k", { title: "down", message: "x" })).toBe(true);
    expect(await openAlert(q, t, "k", { title: "down", message: "x" })).toBe(false);
    expect(await closeAlert(q, t, "k", { title: "back", message: "y" })).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0][0])).toBe("https://ntfy.sh/fixro-bot-7f3k29xq");
  });
});
