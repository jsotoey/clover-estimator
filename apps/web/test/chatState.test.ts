import { describe, expect, it } from "vitest";
import { chatState } from "../lib/chatState";

describe("reopening a draft", () => {
  it("shows the assistant's question from its ask tool and keeps it open", () => {
    const conv = [
      { role: "user", content: [{ type: "text", text: "Window for $600, Jon Soto\n\n[The owner attached 1 photo. They will be added to the estimate automatically.]" }] },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "ask_owner", input: { question: "What's the customer's address?", options: ["Same as last time"] } }] },
    ];
    const c = chatState(conv);
    expect(c.lines).toEqual([
      { role: "user", text: "Window for $600, Jon Soto" },
      { role: "assistant", text: "What's the customer's address?" },
    ]);
    expect(c.ask).toBeTruthy();
  });
  it("a question that was already answered isn't open any more", () => {
    const conv = [
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "ask_owner", input: { question: "Address?" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }, { type: "text", text: "12 Main St" }] },
    ];
    expect(chatState(conv).ask).toBeNull();
  });
});
