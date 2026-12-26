import { db } from "@/lib/db";
import { retellSignatureOk, checkUsageAlert, storeRetellCall } from "@/lib/calls";
import { reviewCall } from "@/lib/callReview";

/**
 * Retell calls this when a call ends (and again when its analysis is ready). Register it on the Retell agent as
 *   https://<app>/api/retell/webhook?store=<store slug>
 * It needs RETELL_API_KEY in Railway (the key with the webhook badge) to check the signature.
 * Stores the call length, summary and transcript, and counts the minutes toward the month.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();
  if (!retellSignatureOk(raw, process.env.RETELL_API_KEY ?? "", req.headers.get("x-retell-signature"))) return new Response("bad signature", { status: 401 });
  let body: { event?: string; call?: Record<string, unknown> };
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const call = body.call ?? {};
  const callId = typeof call.call_id === "string" ? call.call_id : null;
  if (!callId || (body.event !== "call_ended" && body.event !== "call_analyzed")) return new Response("ok");

  const slug = new URL(req.url).searchParams.get("store") ?? "";
  const known = await db().query<{ merchant_id: number }>(`SELECT merchant_id FROM calls WHERE call_id = $1`, [callId]);
  const m = known.rows[0]?.merchant_id ?? (await db().query<{ id: number }>(`SELECT id FROM merchants WHERE slug = $1 AND active`, [slug])).rows[0]?.id;
  if (!m) return new Response("unknown store", { status: 404 });

  await storeRetellCall(m, call);
  await checkUsageAlert(m, req).catch((e) => console.error("usage alert failed", e));
  // Owner review of the call (code tags always; AI write-up when a key is set). Never blocks or fails the webhook.
  if (body.event === "call_ended" || body.event === "call_analyzed") await reviewCall(callId, body.event === "call_analyzed").catch((e) => console.error("call review failed", e));
  return new Response("ok");
}
