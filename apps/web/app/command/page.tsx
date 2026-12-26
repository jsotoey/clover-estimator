import type { Metadata } from "next";
import { getSession } from "@/lib/session";
import PinScreen from "../components/PinScreen";
import CommandCenter from "../components/CommandCenter";

export const metadata: Metadata = { title: "Command", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Owner-only: how the phone assistant is doing, per store and per call. Not linked from any client's screens. */
export default async function CommandPage() {
  const s = await getSession();
  if (!s) return <PinScreen />;
  if (s.role !== "admin")
    return <main className="mx-auto max-w-md p-6"><p className="text-sm">This page is for the owner only. <a href="/" className="font-semibold text-brand underline">Back</a></p></main>;
  return <CommandCenter businessName={s.merchant.name} />;
}
