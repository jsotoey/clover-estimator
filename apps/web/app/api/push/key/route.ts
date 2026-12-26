import { pushKeys } from "@/lib/push";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";
/** The public half of the alert key, for the phone to subscribe with. Only for someone signed in. */
export async function GET() {
  if (!(await getSession())) return Response.json({ error: "sign in" }, { status: 401 });
  return Response.json({ key: (await pushKeys()).publicKey });
}
