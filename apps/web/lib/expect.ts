/**
 * "What happens next": plain sentences for the estimate screen, saying who moves next (you, the customer or the app)
 * and what to expect. Pure, so the wording is tested. Money and dates arrive already formatted.
 */
export type Who = "you" | "customer" | "app";
export interface Expect { title: string; items: { who: Who; text: string }[] }

export interface ExpectInput {
  name: string;                       // customer's first name
  accepted: boolean;
  expires?: string | null;            // "Jan 23", when the estimate stops being good
  deposit?: { status: string; amount: string; paidAmount?: string | null; tip?: string | null } | null;
  balance?: { status: string; amount: string; paidAmount?: string | null; tip?: string | null } | null;
  install?: { status: string; date: string; materials: string } | null;
  installsOn: boolean;                // the store pencils in installs after a deposit
  everyMinutes: number;               // how often the bot looks at Clover right now
}

const paid = (s?: string | null) => s === "paid" || s === "paid_in_person";
const open = (s?: string | null) => s === "waiting" || s === "failed" || s === "approved" || s === "sending";

export function whatsNext(x: ExpectInput): Expect | null {
  const { name } = x;
  const look = x.everyMinutes < 1 ? "about every 30 seconds" : `about every ${x.everyMinutes} minutes`;
  if (!x.accepted)
    return { title: "What happens next", items: [
      { who: "customer", text: `${name} opens the estimate from Clover's email (or text) and taps Accept.${x.expires ? ` It's good until ${x.expires}.` : ""}` },
      { who: "app", text: `This screen turns to "Accepted" shortly after their tap. The bot looks at Clover ${look}.` },
      { who: "you", text: `Nothing to do. If ${name} says yes in person or by phone, tap "Mark accepted" below.` },
    ] };

  const d = x.deposit, b = x.balance;
  if (d && !paid(d.status)) {
    if (d.status === "sent")
      return { title: "What happens next", items: [
        { who: "customer", text: `${name} pays the ${d.amount} deposit from the invoice email. The pay page lets them add a tip, so the amount paid can be higher.` },
        { who: "app", text: `Marks it paid when Clover does, usually within a minute (checking ${look}).${x.installsOn ? " Then the install is penciled in on your calendar." : ""}` },
        { who: "you", text: `If they pay you in person (cash, check, card), tap "Deposit paid" below.` },
      ] };
    if (d.status === "approved" || d.status === "sending")
      return { title: "What happens next", items: [{ who: "app", text: "Putting the deposit invoice into Clover and emailing it. About a minute." }] };
    return { title: "What happens next", items: [
      { who: "you", text: `Tap "Send deposit" below to email ${name} the ${d.amount} deposit invoice.` },
      { who: "app", text: x.installsOn ? "When it's paid, the install is penciled in on your calendar." : "When it's paid, this screen says so." },
    ] };
  }

  if (b && paid(b.status)) return { title: "All done", items: [{ who: "app", text: `Paid in full${b.tip ? ` (includes a ${b.tip} tip on the last payment)` : ""}. Nothing left to do.` }] };
  const dep = d ? [{ who: "app" as Who, text: `Deposit received: ${d.paidAmount ?? d.amount}${d.tip ? ` (includes a ${d.tip} tip)` : ""}.` }] : [];
  const i = x.install;
  if (x.installsOn && d && (!i || ["to_book", "booking", "to_reschedule"].includes(i.status)))
    return { title: "What happens next", items: [...dep, { who: "app", text: "Booking the install on your calendar. About a minute." }] };
  if (x.installsOn && i && ["tentative", "to_confirm"].includes(i.status))
    return { title: "What happens next", items: [...dep,
      { who: "you", text: i.materials === "ordered" ? `Order the materials. The install is penciled in for ${i.date}. Tap "Materials in" when they arrive to confirm it.` : `The install is penciled in for ${i.date}. Tap "Materials in" to confirm it.` },
      { who: "you", text: `After the job, tap "Send balance" (${b?.amount ?? "the rest"}).` },
    ] };
  if (b && !paid(b.status)) {
    if (b.status === "sent")
      return { title: "What happens next", items: [
        { who: "customer", text: `${name} pays the ${b.amount} balance from the invoice email.` },
        { who: "app", text: `Marks it paid when Clover does (checking ${look}).` },
        { who: "you", text: `Paid you in person? Tap "Balance paid" below.` },
      ] };
    if (open(b.status))
      return { title: "What happens next", items: [...dep,
        ...(i && i.status === "confirmed" ? [{ who: "you" as Who, text: `Install is confirmed for ${i.date}.` }] : []),
        { who: "you", text: `When the job is done, tap "Send balance" (${b.amount}).` },
      ] };
  }
  if (b && paid(b.status)) return { title: "All done", items: [{ who: "app", text: `Paid in full${b.tip ? ` (includes a ${b.tip} tip on the last payment)` : ""}. Nothing left to do.` }] };
  return null;
}
