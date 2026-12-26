/** The app's public https address, for links in emails and for Google to call back. Null when it can't be told. */
export function publicOrigin(req?: Request): string | null {
  const dom = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (dom) return `https://${dom}`;
  const env = process.env.APP_ORIGIN?.trim().replace(/\/$/, "");
  if (env) return env;
  const host = req?.headers.get("x-forwarded-host") ?? req?.headers.get("host");
  return host && !/^localhost|^127\./.test(host) ? `https://${host}` : null;
}

/** Where the shop's own app lives, for links in emails to the shop (Calls screen). Set STAFF_APP_ORIGIN so they open on the address the phone app was added from. */
export function staffOrigin(req?: Request): string | null {
  const env = process.env.STAFF_APP_ORIGIN?.trim().replace(/\/$/, "");
  return env || publicOrigin(req);
}
