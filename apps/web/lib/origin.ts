/** The app's public https address, for links in emails and for Google to call back. Null when it can't be told. */
export function publicOrigin(req?: Request): string | null {
  const dom = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (dom) return `https://${dom}`;
  const env = process.env.APP_ORIGIN?.trim().replace(/\/$/, "");
  if (env) return env;
  const host = req?.headers.get("x-forwarded-host") ?? req?.headers.get("host");
  return host && !/^localhost|^127\./.test(host) ? `https://${host}` : null;
}
