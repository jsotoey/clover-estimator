import { parseAskOwner } from "./estimateTool";

/**
 * The readable lines of a draft's chat (what each side said, including a question the assistant asked with
 * its ask tool), plus that question's choices if it's still waiting for an answer. So an unfinished estimate
 * reopens exactly where it left off.
 */
export function chatState(conv: unknown): { lines: { role: "user" | "assistant"; text: string }[]; ask: unknown } {
  const lines: { role: "user" | "assistant"; text: string }[] = [];
  let ask: unknown = null;
  if (!Array.isArray(conv)) return { lines, ask };
  for (const m of conv as { role?: string; content?: unknown }[]) {
    if (m?.role !== "user" && m?.role !== "assistant") continue;
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : Array.isArray(m.content) ? (m.content as Record<string, unknown>[]) : [];
    let text = blocks.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text as string).join("\n");
    if (m.role === "user") text = text.replace(/\[The owner attached \d+ photos?\.[^\]]*\]/g, "").trim();
    let pendingAsk: unknown = null;
    if (m.role === "assistant") {
      const askUse = blocks.find((b) => b?.type === "tool_use" && b.name === "ask_owner");
      if (askUse) {
        pendingAsk = parseAskOwner(askUse.input);
        const q = (pendingAsk as { question?: string } | null)?.question;
        if (q && !text.includes(q)) text = text ? `${text}\n${q}` : q;
      }
    }
    if (text.trim()) lines.push({ role: m.role, text: text.trim() });
    // Only a question in the very last message is still open.
    ask = m.role === "assistant" ? pendingAsk : null;
  }
  return { lines, ask };
}

