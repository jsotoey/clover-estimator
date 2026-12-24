import { describe, expect, it } from "vitest";
import { nextOpenInvoice, canSend, isLocked } from "../lib/invoiceFlow";

const inv = (kind: string, status: string) => ({ kind, status });

describe("nextOpenInvoice", () => {
  it("offers the deposit first", () => {
    expect(nextOpenInvoice([inv("deposit", "waiting"), inv("balance", "waiting")])?.kind).toBe("deposit");
  });
  it("does NOT offer the balance while the deposit invoice is emailed but unpaid", () => {
    // This was the bug: once the deposit went out, "Send balance" appeared.
    const n = nextOpenInvoice([inv("deposit", "sent"), inv("balance", "waiting")]);
    expect(n).toMatchObject({ kind: "deposit", status: "sent" });
  });
  it("offers nothing while the deposit invoice is being created or sent", () => {
    expect(nextOpenInvoice([inv("deposit", "approved"), inv("balance", "waiting")])).toBeNull();
    expect(nextOpenInvoice([inv("deposit", "sending"), inv("balance", "waiting")])).toBeNull();
  });
  it("offers the balance once the deposit is paid, either way", () => {
    expect(nextOpenInvoice([inv("deposit", "paid_in_person"), inv("balance", "waiting")])?.kind).toBe("balance");
    expect(nextOpenInvoice([inv("deposit", "paid"), inv("balance", "waiting")])?.kind).toBe("balance");
  });
  it("offers a retry for a failed deposit, not the balance", () => {
    expect(nextOpenInvoice([inv("deposit", "failed"), inv("balance", "waiting")])).toMatchObject({ kind: "deposit", status: "failed" });
  });
  it("a balance-only estimate (0% deposit) offers the balance", () => {
    expect(nextOpenInvoice([inv("balance", "waiting")])?.kind).toBe("balance");
  });
  it("offers nothing when everything is paid or there are no invoices", () => {
    expect(nextOpenInvoice([inv("deposit", "paid_in_person"), inv("balance", "paid")])).toBeNull();
    expect(nextOpenInvoice([])).toBeNull();
  });
});

describe("canSend", () => {
  it("only for waiting or failed invoices", () => {
    expect(canSend(inv("deposit", "waiting"))).toBe(true);
    expect(canSend(inv("deposit", "failed"))).toBe(true);
    expect(canSend(inv("deposit", "sent"))).toBe(false);
    expect(canSend(inv("deposit", "approved"))).toBe(false);
  });
});

describe("isLocked", () => {
  it("both invoices stay locked until the customer accepts", () => {
    expect(isLocked(inv("deposit", "waiting"), false)).toBe(true);
    expect(isLocked(inv("balance", "waiting"), false)).toBe(true); // 0% deposit: balance is the first invoice
  });
  it("unlocks after acceptance", () => {
    expect(isLocked(inv("deposit", "waiting"), true)).toBe(false);
  });
  it("a failed send can always be retried", () => {
    expect(isLocked(inv("deposit", "failed"), false)).toBe(false);
  });
});
