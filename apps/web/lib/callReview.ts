import Anthropic from "@anthropic-ai/sdk";
import { callCostCents, tagCall, TAG_INFO, type CallTag } from "@ce/core";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

/** Estimated cost per minute of a call, in cents (the voice service's rate for the agent). Change with CALL_COST_CENTS_PER_MIN. */
const centsPerMinute = () => { const n = Number(process.env.CALL_COST_CENTS_PER_MIN); return Number.isFinite(n) && n > 0 ? n : 12; };

interface CallRow { call_id: string; merchant_id: number; seconds: number; outcome: string | null; transcript: string | null }
interface Write { went_well: string | null; went_wrong: string | null; fix: string | null }

const SYSTEM = `You review one phone call handled by an AI receptionist for a small business (a glass and mirror shop).
Use ONLY the transcript and the problem tags you are given. Do not invent facts, prices or numbers.
Answer with JSON only: {"went_well": string, "went_wrong": string, "fix": string}.
went_well: what the agent did right (one or two short sentences). went_wrong: what hurt the call, naming the moment (one or two short sentences, empty string if nothing).
fix: the single most useful change to the agent's script, written as an instruction. Plain words, no em dashes, each under 300 characters.`;

async function aiWrite(transcript: string, tags: CallTag[]): Promise<Write | null> {
  if (!process.env.ANTHROPIC_API_KEY?.trim() || process.env.CALL_REVIEW_AI === "off") return null;
  try {
    const client = new Anthropic({ apiKey: env.anthropicKey() });
    const res = await client.messages.create({
      model: env.model, max_tokens: 500, system: SYSTEM,
      messages: [{ role: "user", content: `Problem tags found by code: ${tags.map((t) => TAG_INFO[t].label).join("; ") || "none"}\n\nTranscript:\n${transcript.slice(0, 12000)}` }],
    });
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/\u2014/g, ",").trim().slice(0, 400) : null);
    return { went_well: s(j.went_well), went_wrong: s(j.went_wrong), fix: s(j.fix) };
  } catch (e) { console.error("call review AI failed", e); return null; }
}

/** Review one stored call: tags and cost from code, plus the AI write-up when a key is set. Safe to run again. */
export async function reviewCall(callId: string, withAi = true): Promise<boolean> {
  const { rows } = await db().query<CallRow>(`SELECT call_id, merchant_id, seconds, outcome, transcript FROM calls WHERE call_id = $1`, [callId]);
  const c = rows[0];
  if (!c || !c.transcript) return false;
  const tags = tagCall({ transcript: c.transcript, seconds: c.seconds, outcome: c.outcome });
  const w = withAi ? await aiWrite(c.transcript, tags) : null;
  await db().query(
    `INSERT INTO call_reviews (call_id, merchant_id, tags, cost_cents, went_well, went_wrong, fix, ai)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (call_id) DO UPDATE SET tags = EXCLUDED.tags, cost_cents = EXCLUDED.cost_cents,
       went_well = COALESCE(EXCLUDED.went_well, call_reviews.went_well), went_wrong = COALESCE(EXCLUDED.went_wrong, call_reviews.went_wrong),
       fix = COALESCE(EXCLUDED.fix, call_reviews.fix), ai = call_reviews.ai OR EXCLUDED.ai, reviewed_at = now()`,
    [c.call_id, c.merchant_id, tags, callCostCents(c.seconds, centsPerMinute()), w?.went_well ?? null, w?.went_wrong ?? null, w?.fix ?? null, !!w]);
  return true;
}
