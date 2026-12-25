import { getSession } from "@/lib/session";
import PinScreen from "../components/PinScreen";
import CallsList from "../components/CallsList";

export const dynamic = "force-dynamic";

export default async function CallsPage() {
  const s = await getSession();
  return s ? <CallsList businessName={s.merchant.name} /> : <PinScreen />;
}
