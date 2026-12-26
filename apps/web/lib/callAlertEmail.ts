/** The "someone called" email to the shop: branded, scannable on a phone, and louder when it's urgent. */
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type CallAlert = { storeName: string; name: string; phone: string; email: string; question: string; urgent: boolean; link: string | null };

export function callAlertSubject(o: Pick<CallAlert, "name" | "phone" | "urgent">): string {
  const who = o.name || o.phone;
  return o.urgent ? `🚨 URGENT: ${who} needs a call back` : `📞 New call from ${who}`;
}

export function callAlertText(o: CallAlert): string {
  return [
    o.urgent ? "🚨 URGENT CALL 🚨" : "📞 New call",
    "",
    o.name ? `Name: ${o.name}` : "",
    `Phone: ${o.phone}`,
    o.email ? `Email: ${o.email}` : "",
    "",
    `What they need: ${o.question}`,
    "",
    o.link ? `Open the Calls screen: ${o.link}` : "",
  ].filter((x, i, a) => x !== "" || (a[i - 1] !== "" && i > 0)).join("\n");
}

export function callAlertHtml(o: CallAlert): string {
  const accent = o.urgent ? "#d92d20" : "#ecc04f";
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const row = (label: string, value: string) =>
    `<tr><td style="padding:10px 0;border-top:1px solid #ececec;font:600 12px ${font};letter-spacing:.06em;text-transform:uppercase;color:#7a7a72;width:96px;vertical-align:top">${label}</td><td style="padding:10px 0;border-top:1px solid #ececec;font:16px/1.45 ${font};color:#111">${value}</td></tr>`;
  const tel = o.phone.replace(/[^\d+]/g, "");
  const banner = o.urgent
    ? `<tr><td style="background:#d92d20;padding:14px 24px;font:800 15px ${font};letter-spacing:.08em;color:#fff;text-align:center">🚨&nbsp; URGENT &nbsp;·&nbsp; CALL THEM BACK NOW &nbsp;🚨</td></tr>`
    : "";
  const button = (href: string, label: string, bg: string, fg: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:6px 8px 0 0;padding:13px 22px;border-radius:12px;background:${bg};color:${fg};font:700 15px ${font};text-decoration:none">${label}</a>`;
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f0"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e4e4de">
${banner}
<tr><td style="background:#111;padding:22px 24px">
<div style="font:800 22px ${font};letter-spacing:.14em;color:#fff"><span style="display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;border-radius:6px;background:${accent};color:#111;font-size:14px;margin-right:10px">✓</span>FIXRO</div>
<div style="font:600 11px ${font};letter-spacing:.28em;color:${accent};margin-top:6px;text-transform:uppercase">${esc(o.storeName)} · ${o.urgent ? "Urgent call" : "New call"}</div>
</td></tr>
<tr><td style="padding:22px 24px 8px">
<div style="font:800 24px/1.2 ${font};color:#111">${o.urgent ? "🚨 " : "📞 "}${esc(o.name || o.phone)}</div>
<div style="font:15px/1.5 ${font};color:#55554e;margin-top:4px">${o.urgent ? "Marked urgent. They are waiting to hear from you." : "Left a message through the phone assistant."}</div>
</td></tr>
<tr><td style="padding:6px 24px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${o.name ? row("Name", esc(o.name)) : ""}${row("Phone", `<a href="tel:${esc(tel)}" style="color:#111;font-weight:700;text-decoration:none">${esc(o.phone)}</a>`)}${o.email ? row("Email", `<a href="mailto:${esc(o.email)}" style="color:#111;text-decoration:none">${esc(o.email)}</a>`) : ""}${row("Needs", esc(o.question))}
</table></td></tr>
<tr><td style="padding:14px 24px 26px">${button(`tel:${tel}`, `${o.urgent ? "🚨 " : "📞 "}Call ${esc(o.name ? o.name.split(" ")[0] : "them")} now`, accent, o.urgent ? "#fff" : "#111")}${o.link ? button(o.link, "Open Calls", "#111", "#fff") : ""}</td></tr>
</table>
<div style="font:12px ${font};color:#9a9a92;margin-top:14px">Sent by your phone assistant · Powered by Fixro</div>
</td></tr></table></body></html>`;
}
