/**
 * Setup progress for one store: the eight steps from "Clover signed in" to "go live", each with a status, the
 * sub-steps (done or not), what was checked, and which accounts and emails are connected. Pure: the app gathers the
 * facts (database, environment, Resend) and this turns them into the screen. Nothing here calls out or changes anything.
 */

export type StepStatus = "ready" | "attn" | "todo" | "wait";
export type ItemState = "ok" | "bad" | "todo";

export interface SetupFacts {
  now: number; // ms
  clover: { botEmail: string | null; paused: boolean; signedInAt: string | null; signedInOk: boolean | null; storeOk: boolean | null };
  details: { name: string; depositPercent: number; hasPin: boolean; notifyEmail: string | null };
  calendar: { googleReady: boolean; calendarId: string | null; shares: { email: string; role: "reader" | "writer" }[]; watching: boolean; busyCount: number; reachable: boolean | null };
  booking: { enabled: boolean; slug: string; openDays: number; minutes: number; bufferMinutes: number; noticeHours: number; maxDays: number };
  email: { configured: boolean; from: string | null; domain: string | null; domainStatus: "verified" | "pending" | "failed" | "unknown" | "not_checked" };
  phone: { assistant: boolean; agentId: string | null; keySet: boolean; calls: number };
  live: { booking: boolean; phone: boolean; returning: boolean };
}

export type ActionKey = "clover" | "settings" | "booking_page" | "calendar_create" | "none";
export interface SetupStep {
  id: "clover" | "details" | "calendar" | "booking" | "email" | "phone" | "checks" | "live";
  title: string;
  status: StepStatus;
  sum: string;
  desc: string;
  why: string;
  subs: { t: string; done: boolean }[];
  items: { l: string; s: ItemState; v: string }[];
  accts: { l: string; v: string }[];
  actions: { label: string; primary: boolean; key: ActionKey }[];
  help: string;
}

/** A Clover bot sign-in lasts about two weeks (Clover asks for a text code again after that). */
export const CLOVER_SIGNIN_DAYS = 14;
export const CLOVER_WARN_DAYS = 3;

export function cloverDaysLeft(signedInAt: string | null, now: number): number | null {
  if (!signedInAt) return null;
  const t = new Date(signedInAt).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.floor(CLOVER_SIGNIN_DAYS - (now - t) / 86_400_000);
}

const ok = (b: boolean | null | undefined): ItemState => (b ? "ok" : "todo");
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const domainOf = (from: string | null) => from?.match(/@([^>\s]+)>?\s*$/)?.[1]?.toLowerCase() ?? null;
export { domainOf as senderDomain };

function status(allDone: boolean, anyDone: boolean, trouble: boolean): StepStatus {
  if (trouble) return "attn";
  return allDone ? "ready" : anyDone ? "attn" : "todo";
}

export function setupSteps(f: SetupFacts): SetupStep[] {
  // 1. Clover
  const left = cloverDaysLeft(f.clover.signedInAt, f.now);
  const cloverFresh = left !== null && left > CLOVER_WARN_DAYS && f.clover.signedInOk !== false && f.clover.storeOk !== false;
  const clover: SetupStep = {
    id: "clover", title: "Clover connected",
    status: f.clover.signedInAt === null ? "todo" : cloverFresh && !f.clover.paused ? "ready" : "attn",
    sum: f.clover.signedInAt === null ? "Not signed in yet" : left! <= 0 ? "Sign-in has run out" : cloverFresh ? `Signed in, ${plural(left!, "day")} left` : `Sign-in runs out in ${plural(Math.max(left!, 0), "day")}`,
    desc: "The estimator bot is signed in to this store's Clover.",
    why: "Estimates and invoices live in Clover, so the shop and its customers see one system. We do not use a Clover plug-in. A bot employee signs in to the Clover dashboard for us. Clover asks for a text code at sign-in, so a person has to sign the bot in again about every 2 weeks.",
    subs: [
      { t: "Create an Admin employee in the store's Clover just for the bot.", done: !!f.clover.botEmail || f.clover.signedInAt !== null },
      { t: "On the Mac mini, sign in to Clover as that bot and enter the text code.", done: f.clover.signedInAt !== null },
      { t: "In the app: Stores, Clover tab, Start sign-in.", done: f.clover.signedInAt !== null },
      { t: "Check the store name matches what Clover shows.", done: f.clover.storeOk === true },
      { t: "Sign in again every 2 weeks. The app warns you 3 days before.", done: cloverFresh },
    ],
    items: [
      { l: "Bot login saved", s: ok(!!f.clover.botEmail), v: f.clover.botEmail ? "Set" : "Not set" },
      { l: "Signed in", s: f.clover.signedInAt === null ? "todo" : cloverFresh ? "ok" : "bad", v: f.clover.signedInAt === null ? "Never" : left! <= 0 ? "Run out" : `${plural(left!, "day")} left` },
      { l: "Right store in Clover", s: f.clover.storeOk === null ? "todo" : f.clover.storeOk ? "ok" : "bad", v: f.clover.storeOk === null ? "Not checked" : f.clover.storeOk ? "Matches" : "Does not match" },
      { l: "Bot paused", s: f.clover.paused ? "bad" : "ok", v: f.clover.paused ? "Paused" : "Running" },
    ],
    accts: [
      { l: "Bot login", v: f.clover.botEmail ?? "Not set yet" },
      { l: "Where the bot runs", v: "The Mac mini" },
    ],
    actions: [{ label: f.clover.signedInAt === null ? "Start sign-in" : "Re-sign in now", primary: !cloverFresh, key: "clover" }],
    help: "The Clover sign-in is the one thing that needs a person every couple of weeks.",
  };

  // 2. Details
  const dOk = f.details.name.trim().length > 1 && f.details.depositPercent > 0;
  const details: SetupStep = {
    id: "details", title: "Store details",
    status: status(dOk && f.details.hasPin && !!f.details.notifyEmail, dOk, false),
    sum: "Name, deposit, PIN, emails",
    desc: "The basics the app uses on invoices and customer emails.",
    why: "These details print on invoices and emails, and the PIN lets the shop's office open its own screens without a full login. The alert email decides who gets a note when a customer books, moves or cancels.",
    subs: [
      { t: "Set the store name and the usual deposit %.", done: dOk },
      { t: "Add the email that gets booking alerts.", done: !!f.details.notifyEmail },
      { t: "Set a 4 to 8 digit store PIN for the office.", done: f.details.hasPin },
    ],
    items: [
      { l: "Store name", s: ok(f.details.name.trim().length > 1), v: f.details.name },
      { l: "Usual deposit", s: ok(f.details.depositPercent > 0), v: `${f.details.depositPercent}%` },
      { l: "Booking alert email", s: ok(!!f.details.notifyEmail), v: f.details.notifyEmail ?? "Not set" },
      { l: "Store PIN", s: ok(f.details.hasPin), v: f.details.hasPin ? "Set" : "Not set" },
    ],
    accts: [{ l: "Booking alerts go to", v: f.details.notifyEmail ?? "Not set yet" }],
    actions: [{ label: "Edit settings", primary: false, key: "settings" }],
    help: "The alert email is also who the calendar is shared with when it is created automatically.",
  };

  // 3. Calendar
  const hasCal = !!f.calendar.calendarId;
  const calendar: SetupStep = {
    id: "calendar", title: "Booking calendar",
    status: !f.calendar.googleReady ? "attn" : !hasCal ? "todo" : f.calendar.reachable === false || !f.calendar.watching ? "attn" : "ready",
    sum: !f.calendar.googleReady ? "Google is not connected on the server" : !hasCal ? "Not created yet" : f.calendar.shares.length ? `Created, shared with ${plural(f.calendar.shares.length, "person")}`.replace("1 persons", "1 person") : "Created, not shared with anyone yet",
    desc: "A Google Calendar owned by Fixro for this store's visits.",
    why: "Visits need a real calendar the office sees on their phones, and a move in the app has to show up there. The calendar is owned by Fixro's service account, so nothing sits inside the customer's Google account and a change to their IT settings cannot break it.",
    subs: [
      { t: "Add the emails that should see the calendar, with view or edit access.", done: f.calendar.shares.length > 0 },
      { t: "Tap Create the booking calendar. Nothing to copy or paste.", done: hasCal },
      { t: "Check it appears in each person's Google Calendar.", done: hasCal && f.calendar.shares.length > 0 && f.calendar.reachable === true },
      { t: "Optional: share the shop's own jobs calendar for free or busy only, so the app never double-books.", done: f.calendar.busyCount > 0 },
      { t: "Book a test visit and watch it land.", done: false },
    ],
    items: [
      { l: "Google connected on the server", s: ok(f.calendar.googleReady), v: f.calendar.googleReady ? "Yes" : "Not set up" },
      { l: "Calendar created", s: ok(hasCal), v: hasCal ? "Yes" : "Not yet" },
      { l: "Calendar reachable", s: f.calendar.reachable === null ? "todo" : f.calendar.reachable ? "ok" : "bad", v: f.calendar.reachable === null ? "Not checked" : f.calendar.reachable ? "Yes" : "Could not reach it" },
      { l: "Listening for changes in Google", s: ok(f.calendar.watching), v: f.calendar.watching ? "Active" : "Not yet" },
    ],
    accts: [
      { l: "Calendar owner", v: "Fixro's Google service account" },
      ...(f.calendar.shares.length ? f.calendar.shares.map((s) => ({ l: s.role === "writer" ? "Can edit" : "Can view", v: s.email })) : [{ l: "Shared with", v: "No one yet" }]),
    ],
    actions: [{ label: hasCal ? "Apply sharing" : "Create the booking calendar", primary: !hasCal && f.calendar.googleReady, key: "calendar_create" }, { label: "Edit settings", primary: false, key: "settings" }],
    help: "Until a calendar is connected, moving or editing a visit saves in the app only, and the app says so.",
  };

  // 4. Booking page
  const booking: SetupStep = {
    id: "booking", title: "Booking page",
    status: f.booking.enabled && f.booking.openDays > 0 ? "ready" : f.booking.openDays > 0 ? "todo" : "attn",
    sum: f.booking.enabled ? `On, open ${plural(f.booking.openDays, "day")} a week` : "Off",
    desc: "The page customers use to book a free measure.",
    why: "Customers book a free measure without calling. The visit hours, drive gap and notice rules stop double-booking and impossible days, so the office is not cleaning up.",
    subs: [
      { t: "Set visit hours.", done: f.booking.openDays > 0 },
      { t: "Set the drive gap between visits.", done: f.booking.bufferMinutes > 0 },
      { t: "Set minimum notice and how far ahead people can book.", done: f.booking.noticeHours > 0 && f.booking.maxDays > 0 },
      { t: "Turn booking on.", done: f.booking.enabled },
    ],
    items: [
      { l: "Open days each week", s: ok(f.booking.openDays > 0), v: String(f.booking.openDays) },
      { l: "Drive gap between visits", s: ok(f.booking.bufferMinutes > 0), v: `${f.booking.bufferMinutes} min` },
      { l: "Minimum notice", s: ok(f.booking.noticeHours > 0), v: `${f.booking.noticeHours} hours` },
      { l: "Booking is on", s: ok(f.booking.enabled), v: f.booking.enabled ? "Yes" : "Off" },
    ],
    accts: [{ l: "Public booking link", v: `/book/${f.booking.slug}` }],
    actions: [{ label: "Open booking page", primary: false, key: "booking_page" }, { label: "Edit settings", primary: false, key: "settings" }],
    help: "Customers never pick a crew. Crews are only for installs.",
  };

  // 5. Email
  const domain = f.email.domain;
  const dv = f.email.domainStatus;
  const email: SetupStep = {
    id: "email", title: "Customer emails",
    status: !f.email.configured ? "attn" : f.email.from && dv !== "verified" ? "attn" : "ready",
    sum: !f.email.configured ? "Email is not set up on the server" : f.email.from ? (dv === "verified" ? "Sends from the shop address" : "Shop domain not verified") : "Sends from the Fixro address",
    desc: "Confirmation, change and cancel emails.",
    why: "Customers trust an email from the shop's name. Emails from an unverified domain land in spam or do not send at all.",
    subs: [
      { t: "Add the sending domain in Resend, the email service the app uses.", done: f.email.configured && (!f.email.from || dv === "verified" || dv === "pending") },
      { t: "Add the DNS records Resend shows at the domain's registrar.", done: !f.email.from || dv === "verified" },
      { t: "Wait for Resend to show Verified.", done: !f.email.from || dv === "verified" },
      { t: "Send a test email and open it.", done: false },
    ],
    items: [
      { l: "Email service connected", s: ok(f.email.configured), v: f.email.configured ? "Resend" : "Not set up" },
      { l: "Sender address", s: ok(true), v: f.email.from ?? "Fixro default" },
      { l: "Domain verified for sending", s: !f.email.from ? "ok" : dv === "verified" ? "ok" : dv === "not_checked" || dv === "unknown" ? "todo" : "bad", v: !f.email.from ? "Not needed" : dv === "verified" ? "Verified" : dv === "pending" ? "Waiting for DNS" : dv === "failed" ? "Failed" : "Could not check" },
    ],
    accts: [
      { l: "Email service", v: "Resend" },
      { l: "Sends from", v: f.email.from ?? "The Fixro default address, with this store's name" },
      ...(domain ? [{ l: "Domain", v: domain }] : []),
      { l: "Replies go to", v: f.details.notifyEmail ?? "Not set yet" },
    ],
    actions: [{ label: "Edit settings", primary: !!f.email.from && dv !== "verified", key: "settings" }],
    help: "A store using the Fixro default sender needs no DNS step. A store with its own address does.",
  };

  // 6. Phone
  const phone: SetupStep = {
    id: "phone", title: "Phone assistant",
    status: f.phone.assistant && f.phone.agentId && f.phone.keySet ? "ready" : f.phone.agentId || f.phone.keySet ? "attn" : "todo",
    sum: f.phone.assistant ? (f.phone.calls ? `On, ${plural(f.phone.calls, "call")} so far` : "On, no calls yet") : f.phone.agentId ? "Agent set up, switched off" : "Not started",
    desc: "The AI receptionist answers missed calls and books visits.",
    why: "Missed calls get answered, booked and written up, so the office stops chasing voicemails. It starts on missed calls only, so the shop's own phone still rings first.",
    subs: [
      { t: "Create the Retell agent from the saved prompt.", done: !!f.phone.agentId },
      { t: "Add the two functions with the shared key.", done: f.phone.keySet },
      { t: "Run the chat test until it passes.", done: f.phone.calls > 0 },
      { t: "You make one live voice call.", done: false },
      { t: "Buy the number, only on your go.", done: false },
      { t: "Set missed-call forwarding at the shop's phone carrier.", done: false },
    ],
    items: [
      { l: "Retell agent linked", s: ok(!!f.phone.agentId), v: f.phone.agentId ? "Linked" : "Not linked" },
      { l: "Shared key set on the server", s: ok(f.phone.keySet), v: f.phone.keySet ? "Set" : "Not set" },
      { l: "Assistant switched on for this store", s: ok(f.phone.assistant), v: f.phone.assistant ? "On" : "Off" },
      { l: "Calls received", s: ok(f.phone.calls > 0), v: String(f.phone.calls) },
    ],
    accts: [
      { l: "Phone service", v: "Retell" },
      { l: "Agent", v: f.phone.agentId ?? "Not linked yet" },
      { l: "Shared key lives in", v: "Railway variable AGENT_API_KEY" },
    ],
    actions: [{ label: "Edit settings", primary: false, key: "settings" }],
    help: "No number is bought until you say go. The voice call and the carrier forwarding are done by hand, so they are never ticked here.",
  };

  // 7. Checks (only what the app can see without changing anything)
  const checksDone = f.booking.enabled && f.calendar.reachable === true;
  const checks: SetupStep = {
    id: "checks", title: "Test checks",
    status: checksDone ? "ready" : f.calendar.reachable === false ? "attn" : "todo",
    sum: checksDone ? "Automatic checks pass. The hand checks are still yours" : "Automatic checks not passing yet",
    desc: "The app checks the booking page and the calendar by itself. The booking test and the voice call are done by hand and are never ticked here.",
    why: "Problems should show up on the sandbox, not in front of a real customer. The app checks what it can. The voice call and the test booking are checked by hand against the checklist in the runbook.",
    subs: [
      { t: "The booking page is on.", done: f.booking.enabled },
      { t: "The calendar answers.", done: f.calendar.reachable === true },
      { t: "Run the booking and phone checks in the runbook by hand.", done: false },
      { t: "Do your final voice check.", done: false },
    ],
    items: [
      { l: "Booking page is on", s: ok(f.booking.enabled), v: f.booking.enabled ? "Yes" : "Off" },
      { l: "Calendar answers", s: f.calendar.reachable === null ? "todo" : f.calendar.reachable ? "ok" : "bad", v: f.calendar.reachable === null ? "Not checked" : f.calendar.reachable ? "Yes" : "No" },
    ],
    accts: [{ l: "Test visits land on", v: f.calendar.calendarId ? "This store's booking calendar" : "No calendar yet" }],
    actions: [],
    help: "On a live store never create a test booking. Only read-only checks.",
  };

  // 8. Go live
  const prior = [clover, details, calendar, booking, email, phone, checks];
  const allReady = prior.every((s) => s.status === "ready");
  const liveCount = Number(f.live.booking) + Number(f.live.phone) + Number(f.live.returning);
  const live: SetupStep = {
    id: "live", title: "Go live",
    status: allReady ? (liveCount === 3 ? "ready" : "attn") : "wait",
    sum: allReady ? `${liveCount} of 3 switches on` : "Locked until steps 1 to 7 are ready",
    desc: "Each switch changes what real customers see.",
    why: "Every switch changes what real customers see, so each one needs your yes. Rollback is the same switch turned off. Visits already booked stay.",
    subs: [
      { t: "Confirm steps 1 to 7 are ready.", done: allReady },
      { t: "You say go for the booking button.", done: f.live.booking },
      { t: "You say go for the phone assistant.", done: f.live.phone },
      { t: "You say go for the returning-customer lookup.", done: f.live.returning },
      { t: "Watch the first day of bookings and calls.", done: false },
      { t: "To roll back, turn the switch off.", done: false },
    ],
    items: [
      { l: "Booking page", s: ok(f.live.booking), v: f.live.booking ? "On" : "Off" },
      { l: "Phone assistant", s: ok(f.live.phone), v: f.live.phone ? "On" : "Off" },
      { l: "Returning-customer lookup", s: ok(f.live.returning), v: f.live.returning ? "On" : "Off" },
    ],
    accts: [{ l: "Who can switch things on", v: "The admin only" }],
    actions: [{ label: "Edit settings", primary: false, key: "settings" }],
    help: "The website's booking button is a separate switch on the website, and you deploy the website yourself.",
  };

  return [clover, details, calendar, booking, email, phone, checks, live];
}

export function setupSummary(steps: SetupStep[]): { ready: number; total: number; next: string | null } {
  const next = steps.find((s) => s.status === "attn" || s.status === "todo");
  return { ready: steps.filter((s) => s.status === "ready").length, total: steps.length, next: next ? next.title : null };
}
