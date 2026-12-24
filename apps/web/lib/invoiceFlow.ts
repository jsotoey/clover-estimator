/**
 * Which invoice the merchant can act on next. Deposit comes first, then balance, and a later invoice
 * is never offered while an earlier one is still open (not yet paid). Money moves only after the
 * customer has said yes.
 */
export interface FlowInvoice { kind: string; status: string }

const SETTLED = new Set(["paid", "paid_in_person"]);
/** Being created or emailed right now: nothing for the merchant to do but wait. */
const IN_FLIGHT = new Set(["approved", "sending"]);

/**
 * The first invoice that is not settled, if the merchant can act on it. Returns null while it is being
 * created (nothing to do yet), and never skips ahead to a later invoice.
 * "sent" is returned so the merchant can still mark it paid; its Send button stays off (see canSend).
 */
export function nextOpenInvoice<T extends FlowInvoice>(invoices: T[]): T | null {
  const order = (k: string) => (k === "deposit" ? 0 : 1);
  const open = [...invoices].sort((a, b) => order(a.kind) - order(b.kind)).find((i) => !SETTLED.has(i.status));
  if (!open || IN_FLIGHT.has(open.status)) return null;
  return open;
}

/** Sending is allowed only for an invoice that has not gone out yet. */
export function canSend(inv: FlowInvoice): boolean {
  return inv.status === "waiting" || inv.status === "failed";
}

/** Locked until the customer accepts the estimate (in Clover's email, or marked by the shop). A failed send can be retried. */
export function isLocked(inv: FlowInvoice, accepted: boolean): boolean {
  return !accepted && inv.status !== "failed";
}
