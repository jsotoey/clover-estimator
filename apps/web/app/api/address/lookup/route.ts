import { lookupAddress } from "@/lib/address";

/** The booking page asks this once the customer has typed a street: it fills in the town and ZIP. Light per-visitor limit. */
export const dynamic = "force-dynamic";
const hits = new Map<string, { n: number; t: number }>();

export async function GET(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "x").split(",")[0].trim();
  const now = Date.now();
  const h = hits.get(ip);
  if (h && now - h.t < 60_000 && h.n >= 12) return Response.json({ found: false }, { status: 429 });
  hits.set(ip, h && now - h.t < 60_000 ? { n: h.n + 1, t: h.t } : { n: 1, t: now });
  if (hits.size > 5000) hits.clear();
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const r = await lookupAddress(q.slice(0, 160));
  return Response.json(r.ok ? { found: true, ...r.found } : { found: false }, { headers: { "cache-control": "no-store" } });
}
