import { db } from "@/lib/db";
import { getSession, pinHash, unauthorized } from "@/lib/session";

/**
 * Admin only: set (or remove) a store's own PIN. That PIN opens only that store: the owner sees their
 * estimates, visits and calendar, not other stores or the admin screens. Only a hash is stored.
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "admin") return unauthorized();
  const b = (await req.json().catch(() => ({}))) as { id?: number; pin?: string | null };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Pick a store." }, { status: 400 });
  const pin = (b.pin ?? "").trim();
  if (!pin) {
    await db().query(`UPDATE merchants SET pin_hash = NULL WHERE id = $1`, [id]);
    return Response.json({ ok: true, removed: true });
  }
  if (!/^\d{4,8}$/.test(pin)) return Response.json({ error: "PIN must be 4 to 8 digits." }, { status: 400 });
  if (process.env.ADMIN_PIN && pin === process.env.ADMIN_PIN.trim())
    return Response.json({ error: "That's your admin PIN. Pick a different one." }, { status: 400 });
  const clash = await db().query(`SELECT 1 FROM merchants WHERE pin_hash = $1 AND id <> $2`, [pinHash(pin), id]);
  if (clash.rowCount) return Response.json({ error: "Another store already uses that PIN." }, { status: 400 });
  const r = await db().query(`UPDATE merchants SET pin_hash = $2 WHERE id = $1`, [id, pinHash(pin)]);
  if (!r.rowCount) return Response.json({ error: "Store not found." }, { status: 404 });
  return Response.json({ ok: true });
}
