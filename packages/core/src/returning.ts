import type { Email } from "./bookingEmail";

/** Returning-customer lookup: a phone number alone never shows a name or address; a code emailed to the address on file does. */
export const RETURNING_CODE_MINUTES = 10;
export const RETURNING_GRANT_MINUTES = 15;
export const RETURNING_MAX_TRIES = 5;
export const RETURNING_MAX_SENDS_PER_HOUR = 5;
export const RETURNING_RESEND_SECONDS = 60;

export const RETURNING_SQL = `
CREATE TABLE IF NOT EXISTS returning_codes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id  integer NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  phone10      text NOT NULL,
  code_hash    text NOT NULL,
  attempts     integer NOT NULL DEFAULT 0,
  used         boolean NOT NULL DEFAULT false,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS returning_codes_lookup_idx ON returning_codes (merchant_id, phone10, created_at DESC);
`;

/** "maria.santos@gmail.com" -> "m••••@gmail.com" (never the full address). */
export function maskEmail(email: string): string {
  const [user, domain] = email.trim().split("@");
  if (!user || !domain) return "your email on file";
  return `${user[0]}••••@${domain}`;
}

export function isCodeShape(v: unknown): v is string { return typeof v === "string" && /^\d{6}$/.test(v.trim()); }

export function returningCodeEmail(p: { to: string; storeName: string; code: string }): Email {
  const subject = `Your ${p.storeName} code: ${p.code}`;
  const text = `Your code is ${p.code}\n\nEnter it on the booking page to fill in your details. It works for ${RETURNING_CODE_MINUTES} minutes.\n\nDidn't ask for this? Ignore this email; nothing was shared.\n\n${p.storeName}`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:420px"><p style="font-size:15px">Your ${p.storeName} code</p><p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:8px 0">${p.code}</p><p style="font-size:14px;color:#555">Enter it on the booking page to fill in your details. It works for ${RETURNING_CODE_MINUTES} minutes.</p><p style="font-size:13px;color:#888">Didn't ask for this? Ignore this email; nothing was shared.</p></div>`;
  return { to: p.to, subject, text, html };
}
