import "./globals.css";
import type { Metadata, Viewport } from "next";
import { getSession } from "@/lib/session";
import { storeAppMetadata } from "@/lib/appName";
import "@fontsource-variable/inter";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";

// Signed in to a store → the tab and the phone home screen show that store's name, not Fixro.
export async function generateMetadata(): Promise<Metadata> {
  const s = await getSession().catch(() => null);
  return storeAppMetadata(s?.merchant.name);
}
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#F6F5F1" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-paper font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
