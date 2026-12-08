import type { Metadata } from "next";
import { getSession, listMerchants } from "@/lib/session";
import { storeAppMetadata } from "@/lib/appName";
import PinScreen from "./components/PinScreen";
import { redirect } from "next/navigation";
import TodayView from "./components/TodayView";

export const dynamic = "force-dynamic";

// "/?store=leal-glass" names the app for that store even before the PIN is entered,
// so "Add to Home Screen" from a link we text out says the store's name.
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }): Promise<Metadata> {
  const s = await getSession().catch(() => null);
  if (s) return storeAppMetadata(s.merchant.name);
  const slug = (await searchParams).store;
  if (!slug) return storeAppMetadata(null);
  const m = (await listMerchants().catch(() => [])).find((x) => x.slug === slug);
  return storeAppMetadata(m?.name);
}

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  // Old links: "/?recent=1" was the list, "/?visit=ID" started an estimate from a visit.
  if (q.recent) redirect("/estimates");
  if (q.visit) redirect(`/new?visit=${encodeURIComponent(q.visit)}`);
  const missing = ["ANTHROPIC_API_KEY", "DATABASE_URL"].filter((k) => !process.env[k]);
  if (!process.env.MERCHANT_PIN && !process.env.ADMIN_PIN) missing.push("ADMIN_PIN");
  if (missing.length)
    return (
      <main className="mx-auto max-w-sm p-6">
        <h1 className="text-2xl font-semibold">Almost ready</h1>
        <p className="mt-2 text-muted">Add these in Railway → web → Variables, then it redeploys on its own:</p>
        <ul className="mt-3 list-disc pl-5 font-mono text-sm">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
      </main>
    );
  const s = await getSession();
  return s
    ? <TodayView businessName={s.merchant.name} admin={s.role === "admin"} />
    : <PinScreen />;
}
