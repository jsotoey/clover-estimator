/**
 * Finish an address for the caller: from a street and town (or just a ZIP) to the full, checked address.
 * Uses Google's Geocoding API (needs GOOGLE_MAPS_API_KEY). Without the key it says so and nothing breaks:
 * callers just keep asking the old way.
 */
export interface Found { street: string; city: string; state: string; zip: string; formatted: string; exact: boolean }
export type Lookup = { ok: true; found: Found } | { ok: false; reason: "no-key" | "not-found" | "error" | "too-short" };

interface Comp { long_name: string; short_name: string; types: string[] }
interface GResult { formatted_address: string; address_components: Comp[]; partial_match?: boolean; geometry?: { location_type?: string } }

/** Pure: turn one Geocoding result into our address parts. */
export function parseResult(r: GResult): Found {
  const get = (t: string, short = false) => { const c = r.address_components.find((x) => x.types.includes(t)); return c ? (short ? c.short_name : c.long_name) : ""; };
  const street = [get("street_number"), get("route", true)].filter(Boolean).join(" ");
  const city = get("locality") || get("sublocality") || get("postal_town") || get("neighborhood");
  const exact = !!get("street_number") && !r.partial_match;
  return { street, city, state: get("administrative_area_level_1", true), zip: get("postal_code"), formatted: r.formatted_address.replace(/, USA$/, ""), exact };
}

/** Lean toward the NJ/NY area so "123 Main St" finds the Main St near the shop first. */
const BOUNDS = "40.2,-74.8|41.2,-73.5";

async function geocode(q: string, key: string, fetcher: typeof fetch): Promise<Found | "error" | null> {
  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&components=country:US&bounds=${encodeURIComponent(BOUNDS)}&key=${key}`;
  const r = await fetcher(url);
  if (!r.ok) return "error";
  const j = (await r.json()) as { status: string; results?: GResult[] };
  if (j.status === "ZERO_RESULTS" || !j.results?.length) return null;
  if (j.status !== "OK") return "error";
  const found = parseResult(j.results[0]);
  return found.zip || found.city ? found : null;
}

/** Any US state the caller may name. Naming a state is never a "different town". */
const STATE_NAMES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming"];
const STATE_WORDS = STATE_NAMES.flatMap((n) => n.split(" "));
const NOT_TOWN = new Set([...STATE_WORDS, "street", "avenue", "road", "drive", "place", "boulevard", "lane", "court", "terrace", "highway", "parkway", "circle", "way", "apt", "unit", "floor", "suite", "new", "jersey", "york", "east", "west", "north", "south", "usa"]);

/** True when the text names a town (a word that is not part of the street) that is not the matched town. */
export function townMismatch(text: string, f: Found): boolean {
  const streetWords = f.street.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const words = text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !NOT_TOWN.has(w) && !streetWords.some((sw) => sw.startsWith(w) || w.startsWith(sw)));
  const city = f.city.toLowerCase();
  return words.length > 0 && words.some((w) => !city.includes(w));
}

const HAS_STATE = new RegExp(`\\b(nj|ny|ct|pa|ma|fl|de|md|${STATE_NAMES.join("|")})\\b`, "i");

export async function lookupAddress(text: string, fetcher: typeof fetch = fetch): Promise<Lookup> {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!key) return { ok: false, reason: "no-key" };
  const q = text.trim();
  if (q.length < 5) return { ok: false, reason: "too-short" };
  try {
    let found = await geocode(q, key, fetcher);
    if (found === "error") return { ok: false, reason: "error" };
    // A loose match (wrong town, no house number) usually means the state was missing: our customers are in NJ first, so try that.
    if ((!found || !found.exact) && !HAS_STATE.test(q) && /\d/.test(q) && /[a-z]/i.test(q)) {
      const nj = await geocode(`${q}, NJ`, key, fetcher);
      if (nj && nj !== "error" && nj.exact) found = nj;
    }
    if (!found) return { ok: false, reason: "not-found" };
    // If they named a town and the match is in a different one, it is not their address: never call that exact.
    if (found.exact && townMismatch(q, found)) found = { ...found, exact: false };
    return { ok: true, found };
  } catch { return { ok: false, reason: "error" }; }
}

export interface Suggestion { id: string; text: string }

/** Type-ahead: street suggestions as someone types (Google Places Autocomplete; needs the Places API turned on for the key). */
export async function suggestAddresses(text: string, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; suggestions: Suggestion[]; reason?: string }> {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  const q = text.trim();
  if (!key) return { ok: false, suggestions: [], reason: "no-key" };
  if (q.length < 3) return { ok: true, suggestions: [] };
  try {
    const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(q)}&types=address&components=country:us&location=40.7,-74.2&radius=60000&key=${key}`;
    const r = await fetcher(url);
    if (!r.ok) return { ok: false, suggestions: [], reason: "error" };
    const j = (await r.json()) as { status: string; predictions?: { place_id: string; description: string }[] };
    if (j.status === "ZERO_RESULTS") return { ok: true, suggestions: [] };
    if (j.status !== "OK") return { ok: false, suggestions: [], reason: j.status };
    return { ok: true, suggestions: (j.predictions ?? []).slice(0, 5).map((p) => ({ id: p.place_id, text: p.description.replace(/, USA$/, "") })) };
  } catch { return { ok: false, suggestions: [], reason: "error" }; }
}

/** The full, checked address for one picked suggestion. */
export async function resolvePlace(placeId: string, fetcher: typeof fetch = fetch): Promise<Lookup> {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!key) return { ok: false, reason: "no-key" };
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(placeId)) return { ok: false, reason: "not-found" };
  try {
    const r = await fetcher(`https://maps.googleapis.com/maps/api/geocode/json?place_id=${encodeURIComponent(placeId)}&key=${key}`);
    if (!r.ok) return { ok: false, reason: "error" };
    const j = (await r.json()) as { status: string; results?: GResult[] };
    if (j.status !== "OK" || !j.results?.length) return { ok: false, reason: "not-found" };
    const f = parseResult(j.results[0]);
    return f.street && f.zip ? { ok: true, found: { ...f, exact: true } } : { ok: false, reason: "not-found" };
  } catch { return { ok: false, reason: "error" }; }
}
