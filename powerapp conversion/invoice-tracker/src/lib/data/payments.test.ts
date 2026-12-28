import { describe, expect, it } from "vitest";
import { settle, type StoredLine } from "./payments";
import type { StoredRecord } from "./records";

// `settle` decides an invoice's payment state from all its CJI3 lines. These cases are the rules, and the
// bugs of the previous system they replace (reviews ACC-01, LOG-01, LOG-02, LOG-03).
const invoice = (over: Partial<StoredRecord> = {}) =>
  ({
    id: "inv1",
    jdaId: "jda3",
    jdaName: "JDA 3",
    projectId: "jda3_CA",
    projectCode: "CA",
    partner: "IBM",
    invoiceNo: "INV-CA-101",
    month: "2026-09",
    currency: "MYR",
    grossMyrMinor: 108000,
    status: "approved",
    stage: "to_be_paid",
    ...over,
  }) as StoredRecord;
const line = (id: string, myr: number | null, over: Partial<StoredLine> = {}) =>
  ({
    id,
    reference: "INV-CA-101",
    name: "TriCipta AI - CA(IBM)",
    group: "jda3",
    currency: "MYR",
    valueTranMinor: myr,
    valueCoAreaMinor: myr,
    postingDate: "2026-09-15",
    invoiceId: "inv1",
    matchState: "none",
    ...over,
  }) as StoredLine;
const states = (s: ReturnType<typeof settle>) => Object.fromEntries(s.lines.map((l) => [l.id, l.data.matchState]));

describe("settling an invoice against its CJI3 lines", () => {
  it("an approved invoice whose lines equal it to the sen becomes Paid, recording what CJI3 paid and when", () => {
    const s = settle(invoice(), [line("a", 100000), line("b", 8000, { postingDate: "2026-10-02" })], "acc2");
    expect(s.move).toEqual({ from: "to_be_paid", to: "paid" });
    expect([s.invoice?.status, s.invoice?.paidMinor, s.invoice?.paidMonth, s.invoice?.paidBy]).toEqual([
      "paid",
      108000,
      "2026-10",
      ["a", "b"],
    ]);
    expect(states(s)).toEqual({ a: "paid", b: "paid" });
    // and what it paid in each month CJI3 posted a payment, for the Payment Table (owner, 2026-12-08)
    expect(s.invoice?.paidByMonth).toEqual({ "2026-09": 100000, "2026-10": 8000 });
  });

  it("an invoice not approved yet holds its lines, and does not move", () => {
    const s = settle(invoice({ stage: "pending_lead", status: "pending" }), [line("a", 108000)], "acc2");
    expect([s.move, s.invoice, states(s)]).toEqual([null, null, { a: "not_approved" }]);
  });

  it("an invoice with no project or month holds its lines: Paid would count nowhere (LOG-01)", () => {
    expect(states(settle(invoice({ projectId: "" }), [line("a", 108000)], "acc2"))).toEqual({ a: "incomplete" });
    expect(states(settle(invoice({ month: "" }), [line("a", 108000)], "acc2"))).toEqual({ a: "incomplete" });
  });

  it("no tolerance: 50 sen over is left for a person, not Paid (LOG-03)", () => {
    const s = settle(invoice(), [line("a", 108050)], "acc2");
    expect([s.move, states(s)]).toEqual([null, { a: "amount_differs" }]);
  });

  it("a part payment waits for the rest, and what it paid so far counts as spent (owner, 2026-12-07)", () => {
    const s = settle(invoice(), [line("a", 54000)], "acc2");
    expect([states(s), s.move, s.invoice?.stage, s.invoice?.partPaidMinor]).toEqual([
      { a: "part_paid" },
      null,
      "to_be_paid",
      54000,
    ]);
    // the rest arrives: Paid, and the part-paid figure goes (paidMinor counts now)
    const paid = settle({ ...invoice(), partPaidMinor: 54000 }, [line("a", 54000), line("b", 54000)], "acc2");
    expect([paid.invoice?.status, paid.invoice?.paidMinor, paid.invoice?.partPaidMinor]).toEqual([
      "paid",
      108000,
      null,
    ]);
    // no longer approved: it no longer counts
    const back = settle(
      invoice({ stage: "pending_lead", status: "pending", partPaidMinor: 54000 }),
      [line("a", 54000)],
      "acc2",
    );
    expect(back.invoice?.partPaidMinor).toBe(null);
  });

  it("a foreign-currency invoice is matched in its own currency; what counts as spent is the MYR CJI3 paid", () => {
    const usd = invoice({ currency: "USD", netMinor: 100000, grossMinor: 108000, grossMyrMinor: 0 });
    const usdLine = (id: string, tran: number, myr: number) =>
      line(id, myr, { currency: "USD", valueTranMinor: tran, valueCoAreaMinor: myr });
    const s = settle(usd, [usdLine("a", 108000, 480600)], "acc2");
    expect([s.move?.to, s.invoice?.paidMinor]).toEqual(["paid", 480600]);
    // part of it: part paid, its MYR counts
    const part = settle(usd, [usdLine("a", 50000, 222500)], "acc2");
    expect([states(part), part.invoice?.partPaidMinor]).toEqual([{ a: "part_paid" }, 222500]);
    // a line in another currency cannot be compared: left for a person
    expect(states(settle(usd, [line("a", 480600)], "acc2"))).toEqual({ a: "amount_differs" });
  });

  it("the vendor must match: a line naming another vendor, or none, is left for a person (owner, 2026-12-07)", () => {
    for (const name of ["TriCipta AI - CA(TDS)", "TriCipta AI - CA"]) {
      const s = settle(invoice(), [line("a", 108000, { name })], "acc2");
      expect([s.move, states(s)]).toEqual([null, { a: "vendor_differs" }]);
    }
    // capitals and spaces do not count; the invoice's vendor field is accepted too
    expect(settle(invoice({ partner: "i b m" }), [line("a", 108000)], "acc2").move?.to).toBe("paid");
    expect(settle(invoice({ partner: "X", vendor: "IBM" }), [line("a", 108000)], "acc2").move?.to).toBe("paid");
    // a person who checked it can still confirm it Paid
    const confirmed = invoice({ paidConfirmed: { lineIds: ["a"], by: "acc2", at: "x", note: "IBM's agent" } });
    expect(settle(confirmed, [line("a", 108000, { name: "TriCipta AI - CA(TDS)" })], "acc2").move?.to).toBe("paid");
  });

  it("a reversal takes a Paid invoice back to its stage, and its paid figures go (ACC-01, LOG-02)", () => {
    const paid = invoice({
      stage: "paid",
      status: "paid",
      paidFrom: "to_be_paid",
      paidBy: ["a"],
      paidMinor: 108000,
      paidMonth: "2026-09",
    });
    const s = settle(paid, [line("a", 108000), line("r", -108000)], "acc2");
    expect(s.move).toEqual({ from: "paid", to: "to_be_paid" });
    expect([s.invoice?.status, s.invoice?.paidMinor, s.invoice?.paidBy]).toEqual(["approved", null, []]);
    expect(states(s)).toEqual({ a: "part_paid", r: "part_paid" });
  });

  it("a person's confirmation pays exactly the lines they checked, and no other set", () => {
    const confirmed = invoice({ paidConfirmed: { lineIds: ["a"], by: "acc2", at: "x", note: "bank charge" } });
    const s = settle(confirmed, [line("a", 107950)], "acc2");
    expect([s.move?.to, s.invoice?.paidMinor, states(s)]).toEqual(["paid", 107950, { a: "manual" }]);
    // a line added later: the confirmation no longer covers the set, so the amounts decide again
    // (107,950 + 60 sen = 108,010: not the invoice, so not Paid)
    expect(settle(confirmed, [line("a", 107950), line("b", 60)], "acc2").move).toBe(null);
  });

  it("a rejected or deleted invoice lets its lines go, to match another", () => {
    for (const inv of [invoice({ stage: "rejected", status: "rejected" }), invoice({ deletedAt: "x" }), null]) {
      const s = settle(inv, [line("a", 108000, { matchState: "not_approved" })], "acc2");
      expect(s.lines).toEqual([{ id: "a", data: { matchState: "none", invoiceId: "", matchedBy: "" } }]);
    }
  });

  it("a line with no MYR amount cannot be compared: left for a person", () => {
    expect(states(settle(invoice(), [line("a", null, { currency: "USD", valueTranMinor: 23000 })], "acc2"))).toEqual({
      a: "amount_differs",
    });
  });
});
