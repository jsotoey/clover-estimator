import { db } from "@/lib/db";
import { syncStore } from "@/lib/calSync";
import { publicOrigin } from "@/lib/origin";

/** Google calls this the moment a store's booking calendar changes. The secret token we gave Google proves it's really them. */
export async function POST(req: Request) {
  const channel = req.headers.get("x-goog-channel-id");
  const token = req.headers.get("x-goog-channel-token");
  const state = req.headers.get("x-goog-resource-state");
  if (!channel || !token) return new Response("bad request", { status: 400 });
  const { rows } = await db().query<{ merchant_id: number }>(`SELECT merchant_id FROM gcal_sync WHERE channel_id = $1 AND channel_token = $2`, [channel, token]);
  if (!rows[0]) return new Response("unknown channel", { status: 404 });
  if (state !== "sync") syncStore(rows[0].merchant_id, publicOrigin(req)).catch((e) => console.error("calendar sync failed", e));
  return new Response("ok");
}
