import type { Metadata } from "next";

const icons = { icon: "/icon-192.png", apple: "/apple-touch-icon.png" };

/** Short store name for a phone home screen: "Leal Glass & Mirror" → "Leal Glass". */
export function shortStoreName(name: string): string {
  const s = name.split(/\s+(?:&|and)\s+/i)[0].trim();
  return s || name.trim();
}

/** Page title and Add to Home Screen name for a store's app. */
export function storeAppMetadata(name: string | null | undefined): Metadata {
  if (!name) return { title: "Fixro Estimates", applicationName: "Fixro Estimates", appleWebApp: { title: "Fixro Estimates", capable: true, statusBarStyle: "default" }, icons };
  const short = shortStoreName(name);
  return { title: `${short} Estimator`, applicationName: short, appleWebApp: { title: short, capable: true, statusBarStyle: "default" }, icons };
}
