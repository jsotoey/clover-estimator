/**
 * Phone alerts when the Clover bot needs a person (signed out, computer asleep or off).
 * Sent with ntfy (free push notifications: install the ntfy app, subscribe to the topic in ALERT_NTFY_TOPIC).
 * Both the bot computer and the web app send them; bot_alerts keeps one alert per problem, plus a
 * "fixed" note when it clears, so the phone never gets the same alert over and over.
 */

export const ALERTS_SQL = `
CREATE TABLE IF NOT EXISTS bot_alerts (
  key      text PRIMARY KEY,
  open     boolean NOT NULL DEFAULT true,
  sent_at  timestamptz NOT NULL DEFAULT now()
);`;

export type Query = (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null }>;

export interface Alert { title: string; message: string; click?: string; urgent?: boolean }

/** A topic is a private name only you know (like a password): anyone who has it can read the alerts. */
export function alertTopicOk(topic: string | undefined): topic is string {
  return !!topic && /^[A-Za-z0-9_-]{12,64}$/.test(topic);
}

export async function pushAlert(topic: string | undefined, a: Alert): Promise<boolean> {
  if (!alertTopicOk(topic)) return false;
  try {
    const r = await fetch(`https://ntfy.sh/${topic}`, {
      method: "POST",
      headers: {
        Title: a.title.replace(/[^\x20-\x7E]/g, ""), // header must be plain ASCII
        Priority: a.urgent ? "high" : "default",
        Tags: a.urgent ? "warning" : "white_check_mark",
        ...(a.click ? { Click: a.click } : {}),
      },
      body: a.message,
      signal: AbortSignal.timeout(10_000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * Open a problem: alert only if it isn't already open (or was last sent more than `repeatHours` ago).
 * Returns true when an alert went out.
 */
export async function openAlert(q: Query, topic: string | undefined, key: string, a: Alert, repeatHours = 6): Promise<boolean> {
  const { rowCount } = await q(
    `INSERT INTO bot_alerts (key, open, sent_at) VALUES ($1, true, now())
     ON CONFLICT (key) DO UPDATE SET open = true, sent_at = now()
     WHERE NOT bot_alerts.open OR bot_alerts.sent_at < now() - make_interval(hours => $2)`,
    [key, repeatHours]
  );
  if (!rowCount) return false;
  return pushAlert(topic, { ...a, urgent: a.urgent ?? true });
}

/** Close a problem; sends the "fixed" note only if an alert had gone out for it. */
export async function closeAlert(q: Query, topic: string | undefined, key: string, a: Alert): Promise<boolean> {
  const { rowCount } = await q(`UPDATE bot_alerts SET open = false WHERE key = $1 AND open`, [key]);
  if (!rowCount) return false;
  return pushAlert(topic, { ...a, urgent: false });
}
