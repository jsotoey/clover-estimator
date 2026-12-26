import { describe, it, expect, vi } from "vitest";

vi.mock("../lib/mail", () => {
  const calls: string[] = [];
  return { sendEmail: vi.fn(async () => { calls.push("x"); return calls.length === 1 ? { sent: false, reason: "Resend 429: Too many requests" } : { sent: true }; }) };
});
import { sendWithRetry } from "../lib/mailRetry";

describe("sendWithRetry", () => {
  it("tries again once when the sender says slow down", async () => {
    const r = await sendWithRetry({ to: "a@b.co", subject: "s", text: "t", html: "<p>t</p>" } as never, null, 5);
    expect(r.sent).toBe(true);
  });
});
