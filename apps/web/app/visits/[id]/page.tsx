import { getSession } from "@/lib/session";
import PinScreen from "../../components/PinScreen";
import VisitDetail from "../../components/VisitDetail";

export const dynamic = "force-dynamic";

/** One visit on its own screen: the customer, what they told us, their photos, and everything you can do with it. */
export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return <PinScreen />;
  const { id } = await params;
  return <VisitDetail id={id} businessName={s.merchant.name} />;
}
