import type { Metadata } from "next";
import ManageVisit from "./ManageVisit";

export const metadata: Metadata = { title: "Your visit", robots: { index: false } };
export const dynamic = "force-dynamic";

/** The customer's own page for one visit: see it, cancel it, or pick another time (until the shop's cut-off). */
export default async function ManagePage({ params }: { params: Promise<{ id: string }> }) {
  return <ManageVisit id={(await params).id} />;
}
