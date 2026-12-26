import type { MetadataRoute } from "next";
import { getSession } from "@/lib/session";
import { shortStoreName } from "@/lib/appName";

export const dynamic = "force-dynamic";

/** Makes "Add to Home Screen" a real installed app on iPhone (needed for phone alerts). */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const s = await getSession().catch(() => null);
  const name = s ? shortStoreName(s.merchant.name) : "Fixro";
  return {
    name, short_name: name, id: "/", start_url: "/", scope: "/", display: "standalone",
    background_color: "#F6F5F1", theme_color: "#F6F5F1",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
