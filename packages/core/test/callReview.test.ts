import { describe, expect, it } from "vitest";
import { callCostCents, parseTranscript, tagCall } from "../src";

const loop = [
  "Agent: It takes about two minutes. Is the number you're calling from the best one?",
  "User: Uh, no, actually.",
  "Agent: I didn't get it. What's the best number?",
  "User: (unintelligible)",
  "Agent: I'm sorry, I didn't catch that.",
  "User: 774.",
  "Agent: Got it. What was the rest of that number?",
  "User: Yeah, come on, this is ridiculous.",
  "Agent: I'm still here. What was the rest of that number?",
].join("\n");

describe("call review", () => {
  it("parses turns and keeps continuation lines", () => {
    const t = parseTranscript("Agent: Hi\nthere\nUser: Hello");
    expect(t).toEqual([{ who: "agent", text: "Hi there" }, { who: "caller", text: "Hello" }]);
  });
  it("flags the phone-number loop from a real call shape", () => {
    const tags = tagCall({ transcript: loop, seconds: 152, outcome: "info" });
    expect(tags).toEqual(expect.arrayContaining(["repeat_loop", "not_heard", "still_here", "frustrated", "no_clean_ending"]));
  });
  it("a clean booking has no tags", () => {
    const ok = "Agent: Hi.\nUser: I need a mirror.\nAgent: We offer a free visit. Want one?\nUser: Yes.\nAgent: You're all set. You can hang up now, goodbye.";
    expect(tagCall({ transcript: ok, seconds: 110, outcome: "booked" })).toEqual([]);
  });
  it("flags an offered visit that was never booked, and long calls", () => {
    const t = "Agent: Want a free visit?\nUser: No thanks.\nAgent: Okay, goodbye.";
    expect(tagCall({ transcript: t, seconds: 200, outcome: "info" })).toEqual(expect.arrayContaining(["walked_away", "long_call"]));
  });
  it("estimates cost from seconds", () => {
    expect(callCostCents(152, 12)).toBe(30);
    expect(callCostCents(0, 12)).toBe(0);
  });
});
