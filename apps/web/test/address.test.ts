import { describe, it, expect } from "vitest";
import { parseResult, lookupAddress } from "../lib/address";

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
