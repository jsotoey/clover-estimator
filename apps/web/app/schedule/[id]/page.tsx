import type { Metadata } from "next";
import ScheduleForm from "./ScheduleForm";

export const metadata: Metadata = { title: "Pick your install date", robots: { index: false } };
export const dynamic = "force-dynamic";

/** The customer's page to pick an install date, reached from the email sent after the deposit is paid. */
export default async function SchedulePage({ params }: { params: Promise<{ id: string }> }) {
  return <ScheduleForm id={(await params).id} />;
}
