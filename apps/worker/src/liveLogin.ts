import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { db, logEvent } from "./db";
import { config } from "./config";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { capture, closeContext, clearProfileLock, quietChromePrompts, forgetSavedSession, writeSavedSession, newPage, saveSession, VIEWPORT, workerProfileDir } from "./browser";
import { checkSession, prefillCredentials } from "./clover/session";
import { activeStore, heartbeat } from "./stores";
import { problem } from "./alert";

/** Ask the store's owner to sign in (once; reuses an open request for that store). Returns the request id. */
export async function requestLogin(reason: string, merchantId: number): Promise<number> {
  const open = await db().query<{ id: number }>(
    `SELECT id FROM clover_login WHERE status IN ('requested','active') AND merchant_id = $1 ORDER BY id DESC LIMIT 1`, [merchantId]
  );
  if (open.rows[0]) return open.rows[0].id;
  const { rows } = await db().query<{ id: number }>(
    `INSERT INTO clover_login (status, reason, merchant_id) VALUES ('requested', $1, $2) RETURNING id`, [reason, merchantId]
  );
  await logEvent(null, "login_needed", { loginId: rows[0].id, reason, merchantId });
  return rows[0].id;
}

/** Claim a pending sign-in request (any store), if someone opened the Clover screen. */
export async function claimLoginRequest(): Promise<{ id: number; merchantId: number } | null> {
  const { rows } = await db().query<{ id: number; merchant_id: number }>(
    `UPDATE clover_login SET status = 'active', updated_at = now(), message = 'Opening Clover…'
     WHERE id = (SELECT id FROM clover_login WHERE status = 'requested' AND merchant_id IS NOT NULL ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, merchant_id`
  );
  return rows[0] ? { id: rows[0].id, merchantId: rows[0].merchant_id } : null;
}

/**
 * The sign-in runs in a normal desktop-size window (Google's robot check needs the room), and the
 * picture sent to the phone is zoomed in on the part that matters: the robot check when it's open,
 * otherwise the login or code box. Taps are mapped back through the same zoom.
 */
type Clip = { x: number; y: number; width: number; height: number };
const FULL: Clip = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height };
let clip: Clip = FULL;

function pad(b: Clip, by: number, minWidth: number): Clip {
  let width = Math.max(b.width + by * 2, minWidth);
  let x = b.x + b.width / 2 - width / 2;
  let y = b.y - by;
  let height = b.height + by * 2;
  x = Math.max(0, Math.min(x, VIEWPORT.width - width));
  y = Math.max(0, y);
  width = Math.min(width, VIEWPORT.width);
  height = Math.min(height, VIEWPORT.height - y);
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export async function focusArea(page: Page): Promise<Clip> {
  // Google's picture check (its own frame, shown on top of the page).
  for (const f of await page.locator('iframe[title*="challenge" i]').all()) {
    const b = await f.boundingBox().catch(() => null);
    if (b && b.width > 100 && b.height > 100 && b.y >= 0 && b.x >= 0 && (await f.isVisible().catch(() => false))) return pad(b, 8, 0);
  }
  // Otherwise the login / code form.
  for (const f of await page.locator("form").all()) {
    if (!(await f.isVisible().catch(() => false))) continue;
    const b = await f.boundingBox().catch(() => null);
    if (b && b.width > 150 && b.height > 80) return pad(b, 40, 420);
  }
  return FULL;
}

/** Tick Clover's "Remember this browser for 14 days" so it asks for a code less often. */
async function rememberBrowser(page: Page): Promise<boolean> {
  const box = page.getByLabel(/remember this browser/i).first();
  if (!(await box.isVisible().catch(() => false))) return false;
  if (!(await box.isChecked().catch(() => true))) await box.check({ timeout: 3000 }).catch(() => {});
  return true;
}

/** Pages Clover only shows to a signed-in merchant. */
const SIGNED_IN_PATH = /^\/(dashboard|estimates|invoice-manager|orders|home|customers|inventory|reporting)(\/|$)/i;

/** True when the focused element (including inside frames) is a box you type into. */
async function textBoxFocused(page: Page): Promise<boolean> {
  for (const f of page.frames()) {
    const yes = await f.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || !document.hasFocus()) return false;
      if (a.tagName === "TEXTAREA" || a.isContentEditable) return true;
      if (a.tagName !== "INPUT") return false;
      return !["checkbox", "radio", "button", "submit", "image", "file", "range", "color", "hidden"].includes((a as HTMLInputElement).type);
    }).catch(() => false);
    if (yes) return true;
  }
  return false;
}

async function setTyping(id: number, typing: boolean) {
  await db().query(`UPDATE clover_login SET typing = $2 WHERE id = $1 AND typing <> $2`, [id, typing]);
}

async function setLogin(id: number, fields: { status?: string; message?: string; frame?: Buffer | null }) {
  await db().query(
    `UPDATE clover_login SET
       status = COALESCE($2, status),
       message = COALESCE($3, message),
       frame = CASE WHEN $4::boolean THEN $5 ELSE frame END,
       frame_at = CASE WHEN $4::boolean THEN now() ELSE frame_at END,
       finished_at = CASE WHEN $2 IN ('done','failed','cancelled') THEN now() ELSE finished_at END,
       updated_at = now()
     WHERE id = $1`,
    [id, fields.status ?? null, fields.message ?? null, fields.frame !== undefined, fields.frame ?? null]
  );
}

async function applyInputs(page: Page, id: number): Promise<void> {
  // Take and delete in one step, so typed text (which can include a code or password) is not kept.
  const { rows } = await db().query<{ kind: string; x: number | null; y: number | null; text: string | null }>(
    `WITH d AS (DELETE FROM clover_login_input WHERE login_id = $1 RETURNING id, kind, x, y, text)
     SELECT kind, x, y, text FROM d ORDER BY id`,
    [id]
  );
  for (const r of rows) {
    if (r.kind === "click" && r.x !== null && r.y !== null) {
      await page.mouse.click(Math.round(clip.x + r.x * clip.width), Math.round(clip.y + r.y * clip.height));
    } else if (r.kind === "type" && r.text) {
      await page.keyboard.type(r.text, { delay: 40 });
    } else if (r.kind === "key" && r.text && /^(Enter|Tab|Backspace|Escape)$/.test(r.text)) {
      await page.keyboard.press(r.text);
    }
  }
}

async function cancelled(id: number): Promise<boolean> {
  const { rows } = await db().query<{ status: string }>(`SELECT status FROM clover_login WHERE id = $1`, [id]);
  return rows[0]?.status === "cancelled";
}

/**
 * Live sign-in: stream the worker's Chrome to the app (about 1.5 frames/second) and apply the merchant's taps
 * and typing until Clover lets us in. Email and password are pre-filled; the person taps "Log in"
 * and handles any code or check Clover shows.
 */
export async function runLiveLogin(id: number): Promise<boolean> {
  const started = Date.now();
  let remembered = false;
  let page: Page | null = null;
  try {
    const { rows: why } = await db().query<{ reason: string | null }>(`SELECT reason FROM clover_login WHERE id = $1`, [id]);
    if (why[0]?.reason === "switch") {
      // Switching Clover logins: forget this store's session completely, so Clover asks who to sign in as.
      await closeContext();
      forgetSavedSession();
      fs.rmSync(workerProfileDir(), { recursive: true, force: true });
      await logEvent(null, "login_switch", { loginId: id });
    }
    page = await newPage();
    clip = FULL;
    if (await checkSession(page)) {
      await saveSession();
      await setLogin(id, { status: "done", message: "Already connected to Clover.", frame: null });
      await logEvent(null, "login_done", { loginId: id, seconds: 0, already: true });
      return true;
    }
    if (config.localSignin) {
      await page.close().catch(() => {});
      page = null;
      // First let the bot sign itself back in with the password saved on this Mac (if there is one).
      if (why[0]?.reason !== "switch") {
        await setLogin(id, { message: "The bot is signing itself back in to Clover…" });
        const auto = await autoSignin();
        if (auto.ok) {
          await setLogin(id, { status: "done", message: "The bot signed itself back in to Clover.", frame: null });
          await logEvent(null, "login_done", { loginId: id, seconds: Math.round((Date.now() - started) / 1000), auto: true });
          return true;
        }
        await logEvent(null, "auto_login_failed", { loginId: id, why: auto.why });
        if (why[0]?.reason === "keepalive") {
          // Found by the routine check, not by a job: don't sit on a sign-in window for 30 minutes.
          // Tell the app (and the phone); the person taps Sign the bot in when ready.
          await setLogin(id, { status: "failed", message: `${AUTO_WHY[auto.why]} Tap Sign the bot in.`, frame: null });
          if (auto.why !== "no_password") await problem(`signin:${activeStore().slug}`, {
            title: `Clover bot needs you (${activeStore().name})`,
            message: `${AUTO_WHY[auto.why]} Open the app's Clover tab and tap Sign the bot in.`,
          });
          return false;
        }
        if (auto.why !== "no_password") {
          await problem(`signin:${activeStore().slug}`, {
            title: `Clover bot needs you (${activeStore().name})`,
            message: `${AUTO_WHY[auto.why]} Sign the bot in on the Mac mini: a Chrome window is open there.`,
          });
        }
      }
      return await runLocalSignin(id, started);
    }
    await page.goto(config.cloverLoginUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForTimeout(1500);
    await prefillCredentials(page);
    await setLogin(id, { message: "Your email and password are filled in. Tap Log in, then type the code Clover texts you." });

    while (Date.now() - started < config.liveLoginTimeoutMs) {
      if (await cancelled(id)) return false;
      await applyInputs(page, id);
      if (!remembered) remembered = await rememberBrowser(page);
      clip = await focusArea(page);
      const shot = await page.screenshot({ type: "jpeg", quality: 80, clip });
      await setLogin(id, { frame: shot });
      await setTyping(id, await textBoxFocused(page));
      // Signed in only once Clover shows a dashboard page (a code/verification step is NOT done yet).
      if (SIGNED_IN_PATH.test(new URL(page.url()).pathname)) {
        await page.waitForTimeout(1500);
        if (SIGNED_IN_PATH.test(new URL(page.url()).pathname)) {
          const seconds = Math.round((Date.now() - started) / 1000);
          await saveSession();
          await setLogin(id, { status: "done", message: "Connected to Clover.", frame: null });
          await logEvent(null, "login_done", { loginId: id, seconds });
          return true;
        }
      }
      await page.waitForTimeout(400);
    }
    await setLogin(id, { status: "failed", message: "Timed out. Open Connect Clover to try again.", frame: null });
    await logEvent(null, "login_timeout", { loginId: id });
    return false;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setLogin(id, { status: "failed", message: `Problem opening Clover: ${msg.slice(0, 200)}`, frame: null });
    await logEvent(null, "login_failed", { loginId: id, error: msg });
    return false;
  } finally {
    await page?.close().catch(() => {});
  }
}

const LOCAL_DEBUG_PORT = 9333;

export const LOCAL_SIGNIN_MESSAGE =
  "Sign in on the Mac: a normal Chrome window opened there. Log in like you always do (tick Remember this browser), then tap I'm signed in here.";

/**
 * Sign-in with the merchant's own, ordinary Google Chrome (no automation attached), on the worker's profile.
 * The worker's browser is closed meanwhile; afterwards it reopens the same profile and uses the sign-in.
 */
async function runLocalSignin(id: number, started: number): Promise<boolean> {
  const dir = workerProfileDir();
  await closeContext();
  clearProfileLock(dir);
  quietChromePrompts(dir);
  // Plain Chrome, nothing attached while you sign in. The local-only debug port lets the worker copy the
  // sign-in out of this window afterwards (Clover keeps it in cookies that Chrome drops when it closes).
  const chrome = spawn(config.chromeApp, [
    `--user-data-dir=${dir}`, `--remote-debugging-port=${LOCAL_DEBUG_PORT}`, "--remote-debugging-address=127.0.0.1",
    "--no-first-run", "--no-default-browser-check", "--new-window", config.cloverLoginUrl,
  ], { stdio: "ignore" });
  let exited = false;
  chrome.on("exit", () => (exited = true));
  chrome.on("error", () => (exited = true));
  await setLogin(id, { message: LOCAL_SIGNIN_MESSAGE, frame: null });

  while (!exited && Date.now() - started < config.liveLoginTimeoutMs) {
    if (await cancelled(id)) { chrome.kill("SIGTERM"); return false; }
    const done = await db().query(
      `DELETE FROM clover_login_input WHERE login_id = $1 AND kind = 'key' AND text = 'SigninDone' RETURNING id`, [id]
    );
    if (done.rowCount) break;
    await heartbeat(process.env.BUILD_SHA?.slice(0, 7)); // still running, just waiting for you
    await new Promise((r) => setTimeout(r, 400)); // short, so "I'm signed in" is picked up right away
  }
  // Copy the sign-in (all cookies, including the temporary ones) before Chrome closes.
  let copied = 0;
  if (!exited) {
    try {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${LOCAL_DEBUG_PORT}`, { timeout: 10_000 });
      const ctx = b.contexts()[0];
      if (ctx) {
        const cookies = await ctx.cookies();
        writeSavedSession(cookies);
        copied = cookies.length;
      }
      await b.close().catch(() => {}); // disconnects only
    } catch (e) {
      console.error("could not copy the sign-in from Chrome:", e instanceof Error ? e.message : e);
    }
  }
  if (!exited) {
    chrome.kill("SIGTERM");
    for (let i = 0; i < 40 && !exited; i++) await new Promise((r) => setTimeout(r, 250));
  }
  await new Promise((r) => setTimeout(r, 300)); // let Chrome release the profile

  if (!copied) forgetSavedSession(); // nothing fresh copied: don't let an old copy overwrite the profile
  const page = await newPage(); // restores the copied sign-in on launch
  try {
    if (await checkSession(page)) {
      await saveSession();
      const seconds = Math.round((Date.now() - started) / 1000);
      await setLogin(id, { status: "done", message: "Connected to Clover.", frame: null });
      await logEvent(null, "login_done", { loginId: id, seconds, local: true });
      return true;
    }
    await setLogin(id, { status: "failed", message: "Clover still shows the login page. Tap Sign in to Clover to try again.", frame: null });
    await logEvent(null, "login_failed", { loginId: id, local: true });
    return false;
  } finally {
    await page.close().catch(() => {});
  }
}

export type AutoWhy = "no_password" | "too_soon" | "code" | "robot_check" | "wrong_password" | "no_form" | "timeout" | "error";

/** Plain words for why the bot couldn't sign itself in (shown in the phone alert). */
export const AUTO_WHY: Record<AutoWhy, string> = {
  no_password: "No bot password is saved on the Mac.",
  too_soon: "The bot already tried signing itself in a few minutes ago.",
  code: "Clover asked for a text code.",
  robot_check: "Clover showed a robot check.",
  wrong_password: "Clover refused the saved bot password, so the bot won't try it again (Clover locks the account after a few wrong tries). Re-run the setup script on the Mac mini with the right password.",
  no_form: "Clover's login page looked different than expected.",
  timeout: "Clover's login didn't finish.",
  error: "Something went wrong opening Clover.",
};

const lastAuto = new Map<number, number>();
/** A short one-way tag of the saved password (never the password), to tell "same password as before" apart. */
export function passwordTag(pw: string): string {
  return createHash("sha256").update(`clover-bot|${pw}`).digest("hex").slice(0, 12);
}
async function refusedBefore(merchantId: number, tag: string): Promise<boolean> {
  // Also counts a refusal seen since the settings file was last saved (covers refusals logged before tags existed).
  let saved: Date | null = null;
  try { saved = statSync(join(homedir(), ".clover-worker.env")).mtime; } catch { /* no settings file */ }
  const { rowCount } = await db().query(
    `SELECT 1 FROM events WHERE
       (type = 'auto_login_refused' AND (detail->>'merchantId')::int = $1 AND detail->>'pw' = $2
        -- A timeout or missing form isn't proof the password is wrong: a person signing in since clears it.
        AND (detail->>'why' = 'wrong_password' OR NOT EXISTS (
          SELECT 1 FROM events d WHERE d.type = 'login_done' AND d.created_at > events.created_at)))
       OR ($3::timestamptz IS NOT NULL AND type = 'auto_login_page' AND created_at > $3::timestamptz
           AND (detail->>'why' = 'wrong_password' OR (detail->>'why' IN ('timeout', 'no_form') AND NOT EXISTS (
             SELECT 1 FROM events d WHERE d.type = 'login_done' AND d.created_at > events.created_at)))
           AND coalesce((detail->>'merchantId')::int, $1) = $1)
     LIMIT 1`,
    [merchantId, tag, saved]
  ).catch(() => ({ rowCount: 1 })); // can't check: don't risk a lockout
  return (rowCount ?? 0) > 0;
}

/**
 * Clover asked for a text code (or a robot check) on the last try and nobody has signed in since.
 * Every new try texts a fresh code to the owner's phone, so wait for a person instead.
 */
async function waitingOnPerson(merchantId: number): Promise<boolean> {
  const { rowCount } = await db().query(
    `SELECT 1 FROM events c WHERE c.type = 'auto_login_page' AND c.detail->>'why' IN ('code', 'robot_check')
       AND coalesce((c.detail->>'merchantId')::int, $1) = $1
       AND NOT EXISTS (SELECT 1 FROM events d WHERE d.type = 'login_done' AND d.created_at > c.created_at)
     LIMIT 1`,
    [merchantId]
  ).catch(() => ({ rowCount: 1 })); // can't check: don't text another code
  return (rowCount ?? 0) > 0;
}

/** Last try from the event log, so a restart doesn't allow an immediate second try. */
async function lastAutoTry(merchantId: number): Promise<number | undefined> {
  const { rows } = await db().query<{ at: Date }>(
    `SELECT max(created_at) AS at FROM events WHERE type = 'auto_login_try' AND (detail->>'merchantId')::int = $1`, [merchantId]
  ).catch(() => ({ rows: [] as { at: Date }[] }));
  return rows[0]?.at ? new Date(rows[0].at).getTime() : undefined;
}
/** Never more than one try in this window per store: repeated failed logins look suspicious to Clover. */
export const AUTO_RETRY_MS = 45 * 60_000;
export function autoAllowed(lastTry: number | undefined, now = Date.now()): boolean {
  return lastTry === undefined || now - lastTry >= AUTO_RETRY_MS;
}

/** What the login page is showing right now (pure, so it can be tested). */
export function loginState(path: string, text: string, robotFrame: boolean): "in" | AutoWhy | "wait" {
  if (SIGNED_IN_PATH.test(path)) return "in";
  if (robotFrame) return "robot_check";
  if (/verification code|enter (the )?code|security code|one-time|verify (it'?s|your)/i.test(text)) return "code";
  if (/incorrect|invalid (email|password)|doesn.t match|wrong password|login attempts|restrict your access|locked/i.test(text)) return "wrong_password";
  return "wait";
}

/**
 * Sign the bot back in by itself, the same way a person would: a plain Chrome window (no automation flags)
 * on the bot's own profile, with the email and password from this Mac's settings file
 * (CLOVER_EMAIL_<STORE> / CLOVER_PASSWORD_<STORE>). Ticks "Remember this browser", so Clover rarely asks
 * for a code. Stops at once (and leaves it to a person) on a code, a robot check or a wrong password.
 */
export async function autoSignin(): Promise<{ ok: true } | { ok: false; why: AutoWhy }> {
  const st = activeStore();
  // Only a bot login saved for this exact store; never the old shared CLOVER_EMAIL/CLOVER_PASSWORD (a person's own).
  if (!st.botLogin) return { ok: false, why: "no_password" };
  // A refused password must never be retried: Clover locks the account after a few wrong tries.
  // It stays off until the saved password is changed (re-run the setup script).
  if (await refusedBefore(st.id, passwordTag(st.botLogin.password))) return { ok: false, why: "wrong_password" };
  // A code or robot check means Clover wants a person: no more tries (and no more texted codes) until one signs in.
  if (await waitingOnPerson(st.id)) return { ok: false, why: "code" };
  if (!autoAllowed(lastAuto.get(st.id) ?? (await lastAutoTry(st.id)))) return { ok: false, why: "too_soon" };
  lastAuto.set(st.id, Date.now());
  await logEvent(null, "auto_login_try", { merchantId: st.id, pw: passwordTag(st.botLogin.password) });

  const dir = workerProfileDir();
  await closeContext();
  clearProfileLock(dir);
  quietChromePrompts(dir);
  const chrome = spawn(config.chromeApp, [
    `--user-data-dir=${dir}`, `--remote-debugging-port=${LOCAL_DEBUG_PORT}`, "--remote-debugging-address=127.0.0.1",
    "--no-first-run", "--no-default-browser-check", "--new-window", config.cloverLoginUrl,
  ], { stdio: "ignore" });
  let exited = false;
  chrome.on("exit", () => (exited = true));
  chrome.on("error", () => (exited = true));
  let result = await autoAttempt(st.botLogin.email, st.botLogin.password, () => exited).catch((e) => {
    console.error("auto sign-in error:", e instanceof Error ? e.message : e);
    return { ok: false, why: "error" } as const;
  });
  if (!exited) {
    chrome.kill("SIGTERM");
    for (let i = 0; i < 40 && !exited; i++) await new Promise((r) => setTimeout(r, 250));
  }
  await new Promise((r) => setTimeout(r, 300)); // let Chrome release the profile
  if (result.ok) {
    // Double-check in the bot's own browser, which reopens with the copied sign-in.
    const page = await newPage();
    try {
      if (await checkSession(page)) await saveSession();
      else result = { ok: false, why: "timeout" };
    } finally { await page.close().catch(() => {}); }
  }
  if (!result.ok && (result.why === "wrong_password" || result.why === "timeout" || result.why === "no_form"))
    // Anything that isn't a clear success or a code/robot check counts as refused: don't try that password again.
    await logEvent(null, "auto_login_refused", { merchantId: st.id, pw: passwordTag(st.botLogin.password), why: result.why });
  console.log(`[auto sign-in] ${st.name}: ${result.ok ? "signed in" : result.why}`);
  return result;
}

type AutoResult = { ok: true } | { ok: false; why: AutoWhy };

/** The typing part of autoSignin, against the plain Chrome it opened. */
async function autoAttempt(emailAddr: string, password: string, exited: () => boolean): Promise<AutoResult> {
  {
    let b: Awaited<ReturnType<typeof chromium.connectOverCDP>> | null = null;
    for (let i = 0; i < 20 && !b && !exited(); i++) {
      b = await chromium.connectOverCDP(`http://127.0.0.1:${LOCAL_DEBUG_PORT}`, { timeout: 3000 }).catch(() => null);
      if (!b) await new Promise((r) => setTimeout(r, 500));
    }
    const ctx = b?.contexts()[0];
    const page = ctx?.pages().find((p) => /clover\.com/.test(p.url())) ?? ctx?.pages()[0];
    if (!b || !ctx || !page) return { ok: false, why: "error" };
    await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => {});
    // Already signed in (a remembered session): nothing to type.
    if (!SIGNED_IN_PATH.test(new URL(page.url()).pathname)) {
      const email = page.getByLabel(/^email$/i).or(page.locator('input[type="email"]')).first();
      if (!(await shows(email, 15_000))) {
        if (SIGNED_IN_PATH.test(new URL(page.url()).pathname)) return finishAuto(ctx);
        await snap(page, "no_form");
        return { ok: false, why: "no_form" };
      }
      await email.fill(emailAddr);
      const pw = page.getByLabel(/^password$/i).or(page.locator('input[type="password"]')).first();
      if (!(await pw.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: /^(next|continue)$/i }).first().click({ timeout: 5000 }).catch(() => {});
      }
      if (!(await shows(pw, 8000))) { await snap(page, "no_form"); return { ok: false, why: "no_form" }; }
      await pw.fill(password);
      await rememberBrowser(page);
      const button = page.getByRole("button", { name: /^(log ?in|sign ?in)$/i }).first();
      if (await button.isVisible().catch(() => false)) await button.click();
      else await pw.press("Enter");
    }
    const until = Date.now() + 60_000;
    while (Date.now() < until) {
      const text = await page.locator("body").innerText({ timeout: 2000 }).catch(() => "");
      let robot = false;
      for (const f of await page.locator('iframe[title*="challenge" i]').all()) if (await f.isVisible().catch(() => false)) robot = true;
      const state = loginState(new URL(page.url()).pathname, text, robot);
      if (state === "in") {
        await page.waitForTimeout(2000); // let Clover finish setting its cookies
        return finishAuto(ctx);
      }
      if (state !== "wait") { await snap(page, state); return { ok: false, why: state }; }
      await page.waitForTimeout(1000);
    }
    await snap(page, "timeout");
    return { ok: false, why: "timeout" };
  }
}

/** Picture + page outline of where a self sign-in stopped (password boxes hidden), for fixing it. */
async function snap(page: import("playwright").Page, why: string) {
  const url = await capture(page, `auto-signin-${why}`, { aria: true }).catch(() => null);
  await logEvent(null, "auto_login_page", { why, merchantId: activeStore().id, url: page.url().split("?")[0], screenshot: url });
}

/** Wait up to `ms` for an element to appear. */
const shows = (l: import("playwright").Locator, ms: number) => l.waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);

async function finishAuto(ctx: import("playwright").BrowserContext): Promise<{ ok: true }> {
  writeSavedSession(await ctx.cookies());
  return { ok: true };
}
