import { describe, it, expect } from "vitest";
import { parseResult, lookupAddress, townMismatch } from "../lib/address";

const result = { formatted_address: "123 Main St, Union, NJ 07083, USA", address_components: [
  { long_name: "123", short_name: "123", types: ["street_number"] }, { long_name: "Main Street", short_name: "Main St", types: ["route"] },
  { long_name: "Union", short_name: "Union", types: ["locality"] }, { long_name: "New Jersey", short_name: "NJ", types: ["administrative_area_level_1"] },
  { long_name: "07083", short_name: "07083", types: ["postal_code"] }] };

describe("address lookup", () => {
  it("turns a map result into street, town and ZIP", () => {
    expect(parseResult(result)).toMatchObject({ street: "123 Main St", city: "Union", state: "NJ", zip: "07083", exact: true });
  });
  it("is not exact without a house number or on a partial match", () => {
    expect(parseResult({ ...result, partial_match: true }).exact).toBe(false);
  });
  it("says it has no key instead of failing", async () => {
    const was = process.env.GOOGLE_MAPS_API_KEY; delete process.env.GOOGLE_MAPS_API_KEY;
    expect(await lookupAddress("123 Main St Union")).toEqual({ ok: false, reason: "no-key" });
    if (was) process.env.GOOGLE_MAPS_API_KEY = was;
  });
  it("finds an address through the map", async () => {
    process.env.GOOGLE_MAPS_API_KEY = "test";
    const fake = (async () => new Response(JSON.stringify({ status: "OK", results: [result] }))) as unknown as typeof fetch;
    const r = await lookupAddress("123 Main St Union", fake);
    expect(r.ok && r.found.zip).toBe("07083");
    delete process.env.GOOGLE_MAPS_API_KEY;
  });
});

describe("loose matches", () => {
  it("retries with NJ when the first match is not exact and no state was given", async () => {
    process.env.GOOGLE_MAPS_API_KEY = "test";
    const loose = { formatted_address: "Main St, Brooklyn, NY 11201, USA", address_components: [
      { long_name: "Main Street", short_name: "Main St", types: ["route"] }, { long_name: "Brooklyn", short_name: "Brooklyn", types: ["sublocality"] },
      { long_name: "NY", short_name: "NY", types: ["administrative_area_level_1"] }, { long_name: "11201", short_name: "11201", types: ["postal_code"] }] };
    const good = { formatted_address: "123 Main St, Hillside, NJ 07205, USA", address_components: [
      { long_name: "123", short_name: "123", types: ["street_number"] }, { long_name: "Main Street", short_name: "Main St", types: ["route"] },
      { long_name: "Hillside", short_name: "Hillside", types: ["locality"] }, { long_name: "NJ", short_name: "NJ", types: ["administrative_area_level_1"] },
      { long_name: "07205", short_name: "07205", types: ["postal_code"] }] };
    const fake = (async (u: string) => new Response(JSON.stringify({ status: "OK", results: [decodeURIComponent(String(u)).includes(", NJ") ? good : loose] }))) as unknown as typeof fetch;
    const r = await lookupAddress("123 Main St Hillside", fake);
    expect(r.ok && r.found.city).toBe("Hillside");
    delete process.env.GOOGLE_MAPS_API_KEY;
  });
});

describe("town mismatch", () => {
  const f = { street: "123 Main St", city: "West Orange", state: "NJ", zip: "07052", formatted: "", exact: true };
  it("flags a named town that does not match", () => { expect(townMismatch("123 Main St Hillside", f)).toBe(true); });
  it("does not treat a named state as a different town", () => {
    const w = { street: "43 Delawanda Dr", city: "Worcester", state: "MA", zip: "01603", formatted: "", exact: true };
    expect(townMismatch("43 Delawanda, Worcester, Massachusetts", w)).toBe(false);
    expect(townMismatch("43 Delawanda Hillside Massachusetts", w)).toBe(true);
  });
  it("accepts the matching town, abbreviations and a street with no town", () => {
    expect(townMismatch("123 Main Street West Orange NJ", f)).toBe(false);
    expect(townMismatch("123 Main St", f)).toBe(false);
  });
});
