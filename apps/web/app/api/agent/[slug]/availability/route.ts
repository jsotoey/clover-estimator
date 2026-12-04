import { openSlots } from "@ce/core";
import { bookingStore, busyTimes } from "@/lib/booking";
import { agentAllowed, agentArgs, say } from "@/lib/agentAuth";

/**
 * For the phone receptionist: what this store books, and open visit times.
 * Args (all optional): date "YYYY-MM-DD" to start from; part_of_day "morning" | "afternoon".
 * Returns up to 3 days with up to 6 times each, plus the project types to choose from.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!agentAllowed(req)) return say({ error: "not allowed" }, 401);
  const store = await bookingStore((await ctx.params).slug);
  if (!store) return say({ error: "This business doesn't take bookings this way." }, 404);
  const { args } = await agentArgs(req);
  const from = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : null;
  const part = args.part_of_day === "morning" || args.part_of_day === "afternoon" ? args.part_of_day : null;
  const s = store.settings;
  const days = openSlots(s, Date.now(), await busyTimes(store.id))
    .filter((d) => !from || d.date >= from)
    .map((d) => ({
      ...d,
      slots: d.slots.filter((x) => {
        if (!part) return true;
        const h = Number(new Date(x.start).toLocaleString("en-US", { timeZone: s.timeZone, hour: "numeric", hour12: false }));
        return part === "morning" ? h < 12 : h >= 12;
      }),
    }))
    .filter((d) => d.slots.length)
    .slice(0, 3)
    .map((d) => ({
      date: d.date,
      day: new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }),
      times: d.slots.filter((_, i, a) => a.length <= 6 || i % Math.ceil(a.length / 6) === 0).slice(0, 6).map((x) => ({ time: x.label, start: x.start })),
    }));
  return say({
    business: store.name,
    visit: `${s.service}, about ${s.minutes} minutes, free`,
    project_types: s.projectTypes,
    days,
    note: days.length ? "Offer two or three of these times. Use the exact 'start' value when booking." : "No open times in the next two weeks. Offer to have someone call them back.",
  });
}
