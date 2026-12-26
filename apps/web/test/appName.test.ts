import { describe, it, expect } from "vitest";
import { shortStoreName, storeAppMetadata } from "../lib/appName";

describe("store app name", () => {
  it("shortens for the home screen", () => {
    expect(shortStoreName("Leal Glass & Mirror")).toBe("Leal Glass");
    expect(shortStoreName("M&J Painting and Reno")).toBe("M&J Painting");
    expect(shortStoreName("Acme")).toBe("Acme");
  });
  it("uses the store name, else Fixro", () => {
    const m = storeAppMetadata("Leal Glass & Mirror");
    expect(m.title).toBe("Leal Glass Estimator");
    expect((m.appleWebApp as { title: string }).title).toBe("Leal Glass");
    expect(storeAppMetadata(null).title).toBe("Fixro Estimates");
  });
});

describe("home screen icon", () => {
  it("gives the app an icon so it can be installed", () => {
    expect((storeAppMetadata("Acme").icons as { apple: string }).apple).toBe("/apple-touch-icon.png");
  });
});
