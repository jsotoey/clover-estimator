import { db } from "@/lib/db";

/** A photo on the customer's own visit, served to whoever holds the visit's private link. */
export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await ctx.params;
  if (!ID.test(id) || !ID.test(fileId)) return new Response("Not found", { status: 404 });
  const { rows } = await db().query<{ data: Buffer; content_type: string }>(
    `SELECT data, content_type FROM files WHERE id = $1 AND booking_id = $2 AND kind = 'photo'`, [fileId, id]);
  if (!rows[0]) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(rows[0].data), { headers: { "content-type": rows[0].content_type, "cache-control": "private, max-age=600" } });
}
