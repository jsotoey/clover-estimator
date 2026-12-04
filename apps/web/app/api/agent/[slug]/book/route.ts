import type { BookingRequest } from "@ce/core";
import { bookingStore } from "@/lib/booking";
import { createBooking } from "@/lib/createBooking";
import { agentAllowed, agentArgs, say } from "@/lib/agentAuth";

/**
 * For the phone receptionist: book a visit, with the booking page's exact rules.
 * Args: first_name, last_name, phone (defaults to the caller's number), email, street, unit?, city, zip,
 *       project_type (one of the store's types; close matches are accepted), details, start (from availability).
 * The bot then puts it on the Clover calendar, and Clover emails the customer.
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
  const b: BookingRequest = {
    firstName: s(args.first_name), lastName: s(args.last_name), email: s(args.email).toLowerCase().replace(/\s+/g, ""),
    phone: s(args.phone) || callerPhone, street: s(args.street), unit: s(args.unit) || undefined, city: s(args.city), zip: s(args.zip),
    projectType, details: `Booked by phone. ${s(args.details)}`.trim(), start: s(args.start),
  };
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const r = await createBooking(store, b, { ip: null, textConsent: false, appOrigin: host ? `https://${host}` : undefined });
  if (!r.ok) return say({ booked: false, problem: r.error, all_problems: r.problems ?? [r.error] }, 200);
  const day = new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
  return say({ booked: true, confirmation: `${day} at ${r.time}`, tell_caller: `You're all set for ${day} at ${r.time}. You'll get a confirmation email shortly.` });
}
