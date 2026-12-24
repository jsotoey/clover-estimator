import { createSign } from "node:crypto";

/**
 * Google Calendar through a service account, with no extra packages. Needs, in Railway → web → Variables:
 *   GOOGLE_SERVICE_ACCOUNT_JSON   the whole JSON key of the service account (never commit it)
 * The store's calendar must be shared with the service account's email ("Make changes to events").
 */
type Key = { client_email: string; private_key: string };

function key(): Key | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const k = JSON.parse(raw) as Key;
    return k.client_email && k.private_key ? { client_email: k.client_email, private_key: k.private_key.replace(/\\n/g, "\n") } : null;
  } catch { return null; }
}

let cached: { token: string; exp: number } | null = null;

async function accessToken(k: Key): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT" });
  const body = b64({ iss: k.client_email, scope: "https://www.googleapis.com/auth/calendar", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(k.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${sig}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description ?? r.status}`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

export const googleConfigured = () => key() !== null;

export interface VisitEvent { title: string; description: string; location: string; start: string; minutes: number; timeZone: string }

/** Put a visit on the calendar. Returns the Google event id. */
export async function addVisit(calendarId: string, v: VisitEvent): Promise<string> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const end = new Date(Date.parse(v.start) + v.minutes * 60_000).toISOString();
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
    body: JSON.stringify({
      summary: v.title, description: v.description, location: v.location,
      start: { dateTime: new Date(v.start).toISOString(), timeZone: v.timeZone },
      end: { dateTime: end, timeZone: v.timeZone },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!r.ok || !j.id) throw new Error(`Google Calendar ${r.status}: ${j.error?.message ?? "error"}`);
  return j.id;
}

/** Busy blocks on the calendar (events Felix added by hand), for the next 90 days. */
export async function busyBlocks(calendarId: string): Promise<{ start: number; end: number }[]> {
  const k = key();
  if (!k) return [];
  const now = new Date();
  const r = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
    body: JSON.stringify({ timeMin: now.toISOString(), timeMax: new Date(now.getTime() + 90 * 864e5).toISOString(), items: [{ id: calendarId }] }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { calendars?: Record<string, { busy?: { start: string; end: string }[] }> };
  return (j.calendars?.[calendarId]?.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}

export type CalRole = "reader" | "writer";
export interface CalShare { email: string; role: CalRole }

/** Body for one calendar-sharing rule. Pure, so it can be tested. */
export function aclBody(s: CalShare) {
  return { role: s.role, scope: { type: "user", value: s.email.trim().toLowerCase() } };
}

async function gfetch(k: Key, path: string, body: unknown, what: string): Promise<{ id?: string }> {
  const r = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!r.ok) throw new Error(`Google Calendar (${what}) ${r.status}: ${j.error?.message ?? "error"}`);
  return j;
}

/** Make a calendar the service account owns (so no one's workspace rules get in the way). Returns its id. */
export async function createVisitCalendar(summary: string, timeZone: string): Promise<string> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const j = await gfetch(k, "/calendars", { summary, timeZone }, "create");
  if (!j.id) throw new Error("Google Calendar did not return a calendar id");
  return j.id;
}

/** Share the calendar with a person. No notification email goes out (a service account can't send one). */
export async function shareCalendar(calendarId: string, s: CalShare): Promise<void> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  await gfetch(k, `/calendars/${encodeURIComponent(calendarId)}/acl?sendNotifications=false`, aclBody(s), "share");
}
