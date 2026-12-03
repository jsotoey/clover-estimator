import { pushAlert } from "@ce/core";
import { getSession, unauthorized } from "@/lib/session";

/** Send one test alert to the phone, so you can check the ntfy app is set up. */
export async function POST() {
  const s = await getSession();
  if (!s) return unauthorized();
  if (!process.env.ALERT_NTFY_TOPIC) return Response.json({ sent: false, problem: "ALERT_NTFY_TOPIC isn't set in Railway (web)." });
  const sent = await pushAlert(process.env.ALERT_NTFY_TOPIC, {
    title: "Test alert from the Clover bot",
    message: "If you can read this on your phone, bot alerts are working.",
  });
  return Response.json({ sent, problem: sent ? null : "ntfy didn't accept it. Check the topic name (12 to 64 letters, numbers, - or _)." });
}
