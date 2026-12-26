import { agentAllowed, agentArgs, say } from "@/lib/agentAuth";
import { lookupAddress } from "@/lib/address";

/**
 * For the phone receptionist: the caller said a street and town (or just a ZIP). We find the full address so the agent
 * can read it back once ("Is that 123 Main Street, Union, 07083?") instead of asking for every piece.
 * Args: street?, city?, zip?, text? (anything they said). Always answers 200 so the call never stalls.
 */
export const dynamic = "force-dynamic";
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function POST(req: Request) {
  if (!agentAllowed(req)) return say({ error: "not allowed" }, 401);
  const { args } = await agentArgs(req);
  const text = s(args.text) || [s(args.street), s(args.city), s(args.zip)].filter(Boolean).join(", ");
  const r = await lookupAddress(text);
  if (!r.ok) return say({ found: false, tell_agent: "I couldn't look that up. Just ask for the street, town and ZIP and read them back to confirm." });
  const f = r.found;
  return say({
    found: true, street: f.street, city: f.city, state: f.state, zip: f.zip, exact: f.exact,
    tell_agent: f.exact
      ? `Read this back, digit by digit for the house number and ZIP, including the state, and ask if it is right: ${f.street}, ${f.city}, ${f.state}, ${f.zip}. If they correct anything, call check_address again with the corrected words plus the state. If yes, use these exact values for the booking.`
      : f.street
        ? "I could not match that exact address. Ask them to say the house number digit by digit, then the street, the town, the state and the ZIP."
        : `The ZIP is in ${f.city}, ${f.state}, ${f.zip}. Ask for the house number and street in ${f.city}.`,
  });
}
