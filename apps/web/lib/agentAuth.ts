import { timingSafeEqual } from "node:crypto";

/**
 * The phone receptionist (Retell) calls our two agent endpoints with a shared secret in the
 * "x-agent-key" header. The secret lives only in the AGENT_API_KEY env var (set in Railway).
 */
export function agentAllowed(req: Request): boolean {
  const want = process.env.AGENT_API_KEY ?? "";
  const got = req.headers.get("x-agent-key") ?? "";
  if (want.length < 24 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** Retell sends {name, args, call}; plain tests send the args directly. */
export async function agentArgs(req: Request): Promise<{ args: Record<string, unknown>; call: Record<string, unknown> }> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const args = (body.args && typeof body.args === "object" ? body.args : body) as Record<string, unknown>;
  const call = (body.call && typeof body.call === "object" ? body.call : {}) as Record<string, unknown>;
  return { args, call };
}

/** Phone receptionist replies: short and plain, because the AI reads them out loud. */
export const say = (data: Record<string, unknown>, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
