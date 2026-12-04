import { ALERTS_SQL, closeAlert, openAlert } from "@ce/core";
import { db } from "@/lib/db";

/**
 * Runs inside the web server every 2 minutes. The bot computer can't report that it's asleep or off,
 * so the web app watches its check-ins and sends the phone alert itself.
 */
export const STALE_MS = 10 * 60_000;

export type BotWatchState = { seenAt: string | null; signingIn: boolean };

/** "down" when the bot computer stopped checking in (and isn't busy with a sign-in), else "up". */
export function botStatus(s: BotWatchState, now = Date.now()): "down" | "up" | "unknown" {
  if (!s.seenAt) return "unknown";
  if (s.signingIn) return "up";
  return now - new Date(s.seenAt).getTime() > STALE_MS ? "down" : "up";
}

export function minutesAgo(seenAt: string, now = Date.now()): number {
  return Math.max(0, Math.round((now - new Date(seenAt).getTime()) / 60_000));
}

let ready = false;
export async function checkBot(): Promise<void> {
  const topic = process.env.ALERT_NTFY_TOPIC;
  if (!topic) return;
  const q = (sql: string, params?: unknown[]) => db().query(sql, params);
  if (!ready) { await q(ALERTS_SQL); ready = true; }
  const beat = await db().query<{ seen_at: string }>(`SELECT seen_at FROM worker_heartbeat WHERE id = 1`);
  const active = await db().query(`SELECT 1 FROM clover_login WHERE status = 'active' LIMIT 1`);
  const seenAt = beat.rows[0]?.seen_at ? new Date(beat.rows[0].seen_at).toISOString() : null;
  const status = botStatus({ seenAt, signingIn: (active.rowCount ?? 0) > 0 });
  const click = `${process.env.APP_URL ?? "https://web-production-9c73aa3b.up.railway.app"}/clover`;
  if (status === "down" && seenAt) {
    await openAlert(q, topic, "bot-down", {
      title: "Clover bot stopped",
      message: `The Mac mini hasn't checked in for ${minutesAgo(seenAt)} minutes (asleep, off, or offline). Bookings are saved and will go into Clover once it's back. Check that the Mac mini is on and awake.`,
      click,
    });
  } else if (status === "up") {
    await closeAlert(q, topic, "bot-down", { title: "Clover bot is back", message: "The Mac mini is checking in again.", click });
  }
}

export function startBotWatch(): void {
  const g = globalThis as unknown as { __botWatch?: NodeJS.Timeout };
  if (g.__botWatch || !process.env.ALERT_NTFY_TOPIC) return;
  g.__botWatch = setInterval(() => { checkBot().catch((e) => console.error("bot watch:", e instanceof Error ? e.message : e)); }, 2 * 60_000);
  g.__botWatch.unref?.();
}
