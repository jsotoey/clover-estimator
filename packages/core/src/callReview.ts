/**
 * Call review: what went wrong on a phone call, found by code (no AI, no network), so it is free, fast and repeatable.
 * The tags are rules over the transcript; the AI write-up (optional, in the app) only explains them.
 */
export type CallTag = "repeat_loop" | "not_heard" | "still_here" | "frustrated" | "long_call" | "no_clean_ending" | "walked_away";

export const TAG_INFO: Record<CallTag, { label: string; fix: string }> = {
  repeat_loop: { label: "Asked the same thing 3+ times", fix: "Cap retries: after two misses on any detail, stop and take a message or use caller ID." },
  not_heard: { label: "Couldn't hear the caller", fix: "Check the line (background voices, speech settings) and ask for the detail once, in smaller pieces." },
  still_here: { label: "Said \"still here\"", fix: "The prompt bans this phrase; if it shows up, the agent is stalling. Add a fallback to move on." },
  frustrated: { label: "Caller got frustrated", fix: "Offer the callback right away instead of trying again." },
  long_call: { label: "Call ran long (over 3 minutes)", fix: "Find the slowest step in the transcript and shorten or skip it." },
  no_clean_ending: { label: "Ended abruptly", fix: "Make sure the goodbye and the \"you can hang up now\" line always come before the call ends." },
  walked_away: { label: "Offered a visit but nothing was booked", fix: "Look at where the caller dropped off and what the agent asked just before." },
};

export interface Turn { who: "agent" | "caller"; text: string }

/** Retell's transcript is lines like "Agent: ..." and "User: ...". Continuation lines belong to the line above. */
export function parseTranscript(t: string | null | undefined): Turn[] {
  const turns: Turn[] = [];
  for (const line of (t ?? "").split(/\r?\n/)) {
    const m = /^\s*(agent|user|caller)\s*:\s*(.*)$/i.exec(line);
    if (m) turns.push({ who: m[1].toLowerCase() === "agent" ? "agent" : "caller", text: m[2] });
    else if (line.trim() && turns.length) turns[turns.length - 1].text += ` ${line.trim()}`;
  }
  return turns;
}

const NOT_HEARD = /(didn'?t (catch|get)|couldn'?t (hear|catch)|say that again|repeat that|could you repeat|what was the rest|come again|didn'?t understand)/i;
const FRUSTRATED = /(frustrat|annoy|ridiculous|this is (stupid|terrible|ridiculous)|useless|not working|speak to (a|an|some)|talk to (a|an|some)|a (real )?person|operator|representative|forget it|never mind|oh my god)/i;
const GOODBYE = /(hang up|goodbye|bye|take care|have a (great|good|nice)|happy holidays)/i;

export function tagCall(o: { transcript: string | null | undefined; seconds: number; outcome: string | null | undefined }): CallTag[] {
  const turns = parseTranscript(o.transcript);
  const agent = turns.filter((t) => t.who === "agent");
  const caller = turns.filter((t) => t.who === "caller");
  const tags: CallTag[] = [];
  const misses = agent.filter((t) => NOT_HEARD.test(t.text)).length;
  const garbled = caller.filter((t) => /unintelligible/i.test(t.text)).length;
  if (misses >= 3) tags.push("repeat_loop");
  if (misses >= 2 || garbled >= 2) tags.push("not_heard");
  if (agent.some((t) => /still (here|there)/i.test(t.text))) tags.push("still_here");
  if (caller.some((t) => FRUSTRATED.test(t.text))) tags.push("frustrated");
  if (o.seconds > 180) tags.push("long_call");
  const last = turns[turns.length - 1];
  const lastAgent = [...agent].pop();
  if (turns.length >= 4 && (last?.who === "caller" || (lastAgent && !GOODBYE.test(lastAgent.text)))) tags.push("no_clean_ending");
  const offered = agent.some((t) => /free (visit|measure)/i.test(t.text));
  if (offered && !["booked", "message", "urgent", "transferred"].includes(o.outcome ?? "")) tags.push("walked_away");
  return tags;
}

/** Estimated cost of a call in cents, from its length and a per-minute rate (the voice service's published rate for the agent). */
export const callCostCents = (seconds: number, centsPerMinute: number): number => Math.max(0, Math.round((seconds / 60) * centsPerMinute));
