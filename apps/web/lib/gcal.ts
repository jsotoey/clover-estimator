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

export interface VisitEvent { title: string; description: string; location: string; start: string; minutes: number; timeZone: string; bookingId?: string }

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
      ...(v.bookingId ? { extendedProperties: { private: { bookingId: v.bookingId } } } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!r.ok || !j.id) throw new Error(`Google Calendar ${r.status}: ${j.error?.message ?? "error"}`);
  return j.id;
}

/**
 * Busy blocks for the next 90 days on the booking calendar plus any of the shop's own calendars (jobs, installs).
 * The shop's calendars only need "free/busy" sharing with our Google account; we never see what the events are.
 */
export async function busyBlocks(calendarId: string, also: string[] = []): Promise<{ start: number; end: number }[]> {
  const k = key();
  if (!k) return [];
  const now = new Date();
  const ids = [calendarId, ...also.filter((x) => x !== calendarId)];
  const r = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
    body: JSON.stringify({ timeMin: now.toISOString(), timeMax: new Date(now.getTime() + 90 * 864e5).toISOString(), items: ids.map((id) => ({ id })) }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: { reason?: string }[] }> };
  const out: { start: number; end: number }[] = [];
  for (const id of ids) {
    const c = j.calendars?.[id];
    if (c?.errors?.length) console.error("google busy times: can't read", id, c.errors.map((e) => e.reason).join(","));
    for (const b of c?.busy ?? []) out.push({ start: Date.parse(b.start), end: Date.parse(b.end) });
  }
  return out;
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

// --- two-way sync: read what the office changed on the calendar ------------------------------------------

export interface CalEvent {
  id: string; status?: string; summary?: string;
  start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
}

/**
 * Events changed since `syncToken` (everything, if null). Cancelled events come back too, flagged status "cancelled".
 * Returns the token for next time. A token Google no longer accepts (410) starts over from a full list.
 */
export async function changedEvents(calendarId: string, syncToken: string | null): Promise<{ events: CalEvent[]; nextSyncToken: string | null; full: boolean }> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const events: CalEvent[] = [];
  let pageToken: string | undefined;
  let token = syncToken;
  for (let guard = 0; guard < 20; guard++) {
    const q = new URLSearchParams({ showDeleted: "true", singleEvents: "true", maxResults: "250" });
    if (token) q.set("syncToken", token);
    if (pageToken) q.set("pageToken", pageToken);
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${q}`, {
      headers: { authorization: `Bearer ${await accessToken(k)}` }, signal: AbortSignal.timeout(15_000),
    });
    if (r.status === 410 && token) { token = null; pageToken = undefined; events.length = 0; continue; }
    const j = (await r.json().catch(() => ({}))) as { items?: CalEvent[]; nextPageToken?: string; nextSyncToken?: string; error?: { message?: string } };
    if (!r.ok) throw new Error(`Google Calendar (changes) ${r.status}: ${j.error?.message ?? "error"}`);
    events.push(...(j.items ?? []));
    if (j.nextPageToken) { pageToken = j.nextPageToken; continue; }
    return { events, nextSyncToken: j.nextSyncToken ?? null, full: !syncToken || token === null };
  }
  throw new Error("Google Calendar (changes): too many pages");
}

/** Ask Google to call `address` whenever this calendar changes. Channels last up to about a week, so they are renewed. */
export async function watchCalendar(calendarId: string, o: { channelId: string; token: string; address: string }): Promise<{ expires: Date }> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const j = (await gfetch(k, `/calendars/${encodeURIComponent(calendarId)}/events/watch`,
    { id: o.channelId, type: "web_hook", address: o.address, token: o.token }, "watch")) as { expiration?: string };
  const exp = Number(j.expiration);
  return { expires: new Date(Number.isFinite(exp) && exp > 0 ? exp : Date.now() + 6 * 864e5) };
}

/** Move a visit on the calendar (the customer or the shop picked a new time). */
export async function moveVisitEvent(calendarId: string, eventId: string, o: { start: string; minutes: number; timeZone: string }): Promise<void> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const end = new Date(Date.parse(o.start) + o.minutes * 60_000).toISOString();
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
    body: JSON.stringify({ start: { dateTime: new Date(o.start).toISOString(), timeZone: o.timeZone }, end: { dateTime: end, timeZone: o.timeZone } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Google Calendar ${r.status}: ${j.error?.message ?? "error"}`);
  }
}

/** Take a visit off the calendar. Already gone (404/410) counts as done. */
export async function deleteVisitEvent(calendarId: string, eventId: string): Promise<void> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: "DELETE", headers: { authorization: `Bearer ${await accessToken(k)}` }, signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar ${r.status}`);
}

/** Change a visit's title, notes or address on the calendar (the shop fixed the customer's details). */
export async function updateVisitEventDetails(calendarId: string, eventId: string, o: { title: string; description: string; location: string }): Promise<void> {
  const k = key();
  if (!k) throw new Error("Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
    body: JSON.stringify({ summary: o.title, description: o.description, location: o.location }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Google Calendar ${r.status}: ${j.error?.message ?? "error"}`);
  }
}

/** Read-only check: can our Google account see this calendar? (null = Google isn't set up here). */
export async function calendarReachable(calendarId: string): Promise<boolean | null> {
  const k = key();
  if (!k) return null;
  try {
    const now = new Date();
    const r = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST",
      headers: { authorization: `Bearer ${await accessToken(k)}`, "content-type": "application/json" },
      body: JSON.stringify({ timeMin: now.toISOString(), timeMax: new Date(now.getTime() + 864e5).toISOString(), items: [{ id: calendarId }] }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) return false;
    const j = (await r.json().catch(() => ({}))) as { calendars?: Record<string, { errors?: unknown[] }> };
    const c = j.calendars?.[calendarId];
    return !!c && !c.errors?.length;
  } catch { return false; }
}
