import { describe, expect, it } from "vitest";
import { isPaidStatus, matchInvoiceRows, parseInvoiceTable } from "../src/clover/fillEstimate";

const headers = ["Reference #", "Invoice #", "Customer", "", "Total", "Sent date", "Due date", "Status", ""];
const rows = [
  ["", "4CEYAYGDB5FN6", "Jon Soto", "", "$955.18", "Nov 20, 2026", "Nov 20, 2026", "Paid", ""],
  ["", "9XK2", "Jon Soto", "", "$1,432.77", "Nov 21, 2026", "Upon receipt", "Unpaid", ""],
  ["", "7QQ", "Maria Lopez", "", "$955.18", "Nov 19, 2026", "", "Overdue", ""],
];

describe("Clover invoice list", () => {
  const parsed = parseInvoiceTable(headers, rows);
  it("reads columns by name", () => {
    expect(parsed[0]).toMatchObject({ number: "4CEYAYGDB5FN6", customer: "Jon Soto", totalCents: 95518, status: "Paid" });
    expect(parsed[1].totalCents).toBe(143277);
  });
  it("matches by first name and amount, ignoring a TEST prefix", () => {
    expect(matchInvoiceRows(parsed, "TEST Jon Soto", 95518).map((r) => r.number)).toEqual(["4CEYAYGDB5FN6"]);
    expect(matchInvoiceRows(parsed, "Maria Lopez", 95518).map((r) => r.number)).toEqual(["7QQ"]);
    expect(matchInvoiceRows(parsed, "Jon Soto", 12345)).toEqual([]);
  });
  it("only Paid counts as paid", () => {
    expect(isPaidStatus("Paid")).toBe(true);
    expect(isPaidStatus("Unpaid")).toBe(false);
    expect(isPaidStatus("Partially paid")).toBe(false);
    expect(isPaidStatus("Overdue")).toBe(false);
  });
});

describe("a paid invoice that picked up a tip", () => {
  const h = ["Reference #", "Invoice #", "Customer", "", "Total", "Sent date", "Due date", "Status", ""];
  const list = parseInvoiceTable(h, [
    ["", "BAL1", "Jonathan Soto CPU4704-WA", "", "$10,662.50", "Dec 26, 2026", "", "Unpaid", ""], // balance, same amount, newer
    ["", "DEP1", "Jonathan Soto CPU4704-WA", "", "$12,261.88", "Dec 25, 2026", "Dec 25, 2026", "Paid", ""], // deposit + $1,599.38 tip
  ]);
  it("does not match the tipped row without allowTip", () => {
    expect(matchInvoiceRows(list, "Jonathan Soto", 1066250).map((r) => r.number)).toEqual(["BAL1"]);
  });
  it("matches it with allowTip, oldest last so the deposit gets its own row", () => {
    expect(matchInvoiceRows(list, "Jonathan Soto", 1066250, { allowTip: true }).map((r) => r.number)).toEqual(["BAL1", "DEP1"]);
    expect(matchInvoiceRows(list, "Jonathan Soto", 1066250, { allowTip: true }).pop()?.number).toBe("DEP1");
  });
  it("ignores an unpaid row that is far off, and a tip bigger than the invoice itself", () => {
    const odd = parseInvoiceTable(h, [["", "X1", "Jonathan Soto", "", "$11,000.00", "", "", "Unpaid", ""], ["", "X2", "Jonathan Soto", "", "$30,000.00", "", "", "Paid", ""]]);
    expect(matchInvoiceRows(odd, "Jonathan Soto", 1066250, { allowTip: true })).toEqual([]);
  });
});

describe("invoice filed under a different Clover customer", () => {
  const h = ["Reference #", "Invoice #", "Customer", "", "Total", "Sent date", "Due date", "Status", ""];
  const list = parseInvoiceTable(h, [["", "G8HSPX3E8Y4VA", "Jonathan Soto CPU4704-WA", "", "$12,261.88", "Dec 25, 2026", "", "Paid", ""]]);
  it("is not found by name, but is by amount when anyName is set", () => {
    expect(matchInvoiceRows(list, "Peter Soto", 1066250, { allowTip: true })).toEqual([]);
    expect(matchInvoiceRows(list, "Peter Soto", 1066250, { allowTip: true, anyName: true }).map((r) => r.number)).toEqual(["G8HSPX3E8Y4VA"]);
  });
});

describe("rows with no invoice number", () => {
  const h = ["Reference #", "Invoice #", "Customer", "Total", "Sent date", "Due date", "Status"];
  const rows = parseInvoiceTable(h, [
    ["G8HSPX3E8Y4VA", "— —", "Jonathan Soto CPU4704-WA", "$10,662.50", "Dec 25, 2026", "Dec 25, 2026", "Paid"],
    ["ZHCG46ZH0JXMA", "— —", "Félix Peg OUCH76", "$325.15", "Dec 19, 2026", "Dec 19, 2026", "Overdue"],
  ]);
  it("treats the dash placeholder as no number, so rows keep their own reference", () => {
    expect(rows.map((r) => r.number)).toEqual(["", ""]);
    expect(rows.map((r) => r.reference)).toEqual(["G8HSPX3E8Y4VA", "ZHCG46ZH0JXMA"]);
  });
  it("finds the paid deposit by amount even though the name differs", () => {
    const m = matchInvoiceRows(rows, "Peter Soto", 1066250, { allowTip: true, anyName: true });
    expect(m).toHaveLength(1);
    expect(m[0].status).toBe("Paid");
  });
});

