import type { BookingRequest } from "@ce/core";
import { bookingStore } from "@/lib/booking";
import { createBooking } from "@/lib/createBooking";
import { agentAllowed, agentArgs, say } from "@/lib/agentAuth";
import { pushAlert } from "@ce/core";
import { noteCall } from "@/lib/calls";

/**
 * For the phone receptionist: book a visit, with the booking page's exact rules.
 * Args: first_name, last_name, phone (defaults to the caller's number), email, street, unit?, city, zip,
 *       project_type (one of the store's types; close matches are accepted), details, start (from availability),
 *       urgent? (true for broken glass / can't wait: still booked at the time chosen, marked URGENT,
 *       and the team gets a phone alert to try for same day).
 * The visit goes on the store's calendar (Google, or Clover through the bot) and the customer gets the confirmation email.
 */
export const dynamic = "force-dynamic";

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!agentAllowed(req)) return say({ error: "not allowed" }, 401);
  const store = await bookingStore((await ctx.params).slug);
  if (!store) return say({ error: "This business doesn't take bookings this way." }, 404);
  const { args, call } = await agentArgs(req);

  // Match what the caller said to one of the store's project types.
  const types = store.settings.projectTypes;
  const said = s(args.project_type).toLowerCase();
  const projectType = types.find((t) => t.toLowerCase() === said)
    ?? types.find((t) => said && (t.toLowerCase().includes(said) || said.includes(t.toLowerCase().split(" ")[0])))
    ?? types.find((t) => /something else|other/i.test(t)) ?? s(args.project_type);

  const callerPhone = s(call.from_number).replace(/^\+1/, "");
  const urgent = args.urgent === true || /^(true|yes)$/i.test(s(args.urgent));
  const b: BookingRequest = {
    firstName: s(args.first_name), lastName: s(args.last_name), email: s(args.email).toLowerCase().replace(/\s+/g, ""),
    phone: s(args.phone) || callerPhone, street: s(args.street), unit: s(args.unit) || undefined, city: s(args.city), zip: s(args.zip),
    projectType, start: s(args.start),
    details: `${urgent ? "URGENT, wants same day if possible (rush fee may apply). " : ""}Booked by phone. ${s(args.details)}`.trim(),
  };
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const r = await createBooking(store, b, { ip: null, textConsent: false, appOrigin: host ? `https://${host}` : undefined });
  if (!r.ok) return say({ booked: false, problem: r.error, all_problems: r.problems ?? [r.error] }, 200);
  await noteCall(store.id, s(call.call_id) || null, { fromNumber: callerPhone, callerName: `${b.firstName} ${b.lastName}`.trim(), outcome: urgent ? "urgent" : "booked", urgent, bookingId: r.id });
  const day = new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
  if (urgent) {
    // Tell the team right away so someone can try to get there sooner.
    await pushAlert(process.env.ALERT_NTFY_TOPIC, {
      title: `URGENT booking: ${b.firstName} ${b.lastName}`,
      message: `${projectType} at ${b.street}, ${b.city}. Booked for ${day} ${r.time}; wants same day if possible. Call ${b.phone}. ${s(args.details)}`.slice(0, 900),
      urgent: true,
    }).catch(() => false);
  }
  return say({
    booked: true, urgent, confirmation: `${day} at ${r.time}`,
    tell_caller: urgent
      ? `You're booked for ${day} at ${r.time}, and I've flagged it as urgent for the team. If anyone can get out to you sooner, even today, they'll call you. A rush fee may apply for same-day service. You'll get a confirmation email shortly.`
      : `You're all set for ${day} at ${r.time}. You'll get a confirmation email shortly.`,
  });
}
