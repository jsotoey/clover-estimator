import { getSession } from "@/lib/session";
import { pushToStore } from "@/lib/push";

export const dynamic = "force-dynamic";
/** "Send me a test alert" button: pushes to this store's phones. */
export async function POST() {
  const sess = await getSession();
  if (!sess) return Response.json({ error: "sign in" }, { status: 401 });
  const r = await pushToStore(sess.merchant.id, { title: "Alerts are on", body: "This is how an urgent call will show up. Tap to open Calls.", url: "/calls", tag: "test" });
  return Response.json(r);
}
