import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { RETURNING_GRANT_MINUTES } from "@ce/core";
import { env } from "./env";

const secret = () => process.env.SESSION_SECRET || createHash("sha256").update(`ce-returning|${process.env.MERCHANT_PIN ?? ""}|${env.databaseUrl()}`).digest("hex");
const mac = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const hashCode = (code: string, merchantId: number, phone10: string): string => mac(`code|${merchantId}|${phone10}|${code.trim()}`);

export function codeMatches(code: string, stored: string, merchantId: number, phone10: string): boolean {
  const a = Buffer.from(hashCode(code, merchantId, phone10)), b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Short-lived proof that this visitor passed the emailed-code check for this store and phone. */
export function makeGrant(merchantId: number, phone10: string, now = Date.now()): string {
  const exp = now + RETURNING_GRANT_MINUTES * 60_000;
  const p = `${merchantId}|${phone10}|${exp}`;
  return `${Buffer.from(p).toString("base64url")}.${mac(`grant|${p}`)}`;
}
export function grantValid(grant: unknown, merchantId: number, phone10: string, now = Date.now()): boolean {
  if (typeof grant !== "string") return false;
  const [pb, sig] = grant.split(".");
  if (!pb || !sig) return false;
  const p = Buffer.from(pb, "base64url").toString();
  const good = Buffer.from(mac(`grant|${p}`)), got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return false;
  const [m, ph, exp] = p.split("|");
  return Number(m) === merchantId && ph === phone10 && Number(exp) > now;
}
