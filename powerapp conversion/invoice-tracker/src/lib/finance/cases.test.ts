import { describe, expect, it } from "vitest";
import { lineVendor, paidAgainst, sameVendor } from "./cji3";
import { isDate, isMonth, monthsBetween } from "./core";
import { beforeTax, convert, fmt, normRate, percentage, toBps, toMinor } from "./money";
import { parseCsv, parseMarkdownTables, toIsoDate, toMonth } from "./sheets";
import { checkMove, movesFrom, statusFor } from "./workflow";

// The invoice tracker's rule test cases (owner, 2026-12-09: positive and negative, the whole system). INV-UP: what
// must work; INV-UN: what must be refused or read as nothing. Pure: no database.

describe("invoice rules: positive cases", () => {
  it.each([
    ["1000", "MYR", 100000],
    ["1,234.56", "MYR", 123456],
    ["0.01", "MYR", 1],
    ["1234.565", "MYR", 123457], // rounded half up to the sen
    [" 2 500.5 ", "MYR", 250050],
    ["1000", "JPY", 1000], // yen has no decimals
    [1080, "MYR", 108000],
  ])("INV-UP01 %j %s is %i in minor units", (typed, currency, minor) => {
    expect(toMinor(typed, currency)).toBe(minor);
  });

  it.each([
    [123456, "MYR", "1,234.56"],
    [5, "MYR", "0.05"],
    [1000, "JPY", "1,000"],
  ])("INV-UP02 %i %s is shown as %s", (minor, currency, shown) => {
    expect(fmt(minor, currency)).toBe(shown);
  });

  it("INV-UP03 tax: 8% of RM 1,000.00 is RM 80.00; RM 1,080.00 with tax is RM 1,000.00 before it", () => {
    expect(percentage(100000, 800)).toBe(8000);
    expect(beforeTax(108000, 800)).toBe(100000);
    expect([toBps("8"), toBps("8.25%".replace("%", "")), toBps("0"), toBps("100")]).toEqual([800, 825, 0, 10000]);
  });

  it("INV-UP04 a rate converts to MYR exactly: USD 1,000.00 at 4.45 is RM 4,450.00", () => {
    expect(normRate("4.4500")).toBe("4.45");
    expect(convert(100000, "USD", "4.45")).toBe(445000);
    expect(convert(1000, "JPY", "0.0298")).toBe(2980); // 1,000 yen at 0.0298 is RM 29.80
  });

  it.each([
    ["2026-09-01", true],
    ["2028-02-29", true],
  ])("INV-UP05 %s is a date", (d, ok) => expect(isDate(d)).toBe(ok));

  it("INV-UP06 months: from one month to another, inclusive", () => {
    expect(isMonth("2026-09")).toBe(true);
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });

  it("INV-UP07 approval steps: what each stage may do next, and the status it shows", () => {
    expect(movesFrom({ stage: "received" }).map((m) => m.to)).toEqual(["with_pm", "to_be_paid", "rejected"]);
    expect(movesFrom({ stage: "to_be_paid" }).map((m) => m.to)).toEqual(["pending_lead"]);
    expect(movesFrom({ stage: "to_be_paid" }, { byCji3: true }).map((m) => m.to)).toEqual(["paid"]);
    expect([statusFor("received"), statusFor("to_be_paid"), statusFor("paid"), statusFor("rejected")]).toEqual([
      "pending",
      "approved",
      "paid",
      "rejected",
    ]);
    expect(checkMove({ stage: "received" }, "to_be_paid")).toBe("");
    expect(checkMove({ stage: "to_be_paid" }, "pending_lead", { note: "Wrong PO" })).toBe("");
  });

  it("INV-UP08 CJI3: the vendor is the name in brackets at the end, compared without case", () => {
    expect(lineVendor("TriCipta AI - CA(IBM)")).toBe("IBM");
    expect(lineVendor("Project (phase 2) (AFED )")).toBe("AFED");
    expect(sameVendor({ name: "TriCipta AI - CA(ibm)" }, { partner: "IBM" })).toBe(true);
  });

  it("INV-UP09 CJI3 against the invoice: equal to the sen, less (part paid) or more", () => {
    expect([paidAgainst(108000, 108000), paidAgainst(108000, 40000), paidAgainst(108000, 108001)]).toEqual([
      "equal",
      "less",
      "more",
    ]);
  });

  it("INV-UP10 CSV files: quoted commas, quotes inside quotes and line breaks in a cell are kept", () => {
    expect(parseCsv('Invoice,Amount\n"INV-1, part 2","1,080.00"\n"Say ""hi""","line\nbreak"')).toEqual([
      ["Invoice", "Amount"],
      ["INV-1, part 2", "1,080.00"],
      ['Say "hi"', "line\nbreak"],
    ]);
  });

  it("INV-UP11 Markdown files: each table becomes a sheet", () => {
    const sheets = parseMarkdownTables(
      "# Week 47\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\ntext\n\n| C |\n|---|\n| 3 |\n",
    );
    expect(sheets.map((s) => s.rows)).toEqual([
      [
        ["A", "B"],
        ["1", "2"],
      ],
      [["C"], ["3"]],
    ]);
  });

  it.each([
    ["09/15/2026", "mdy", "2026-09-15"],
    ["15/09/2026", "dmy", "2026-09-15"],
    ["2026-09-15", "dmy", "2026-09-15"],
  ])("INV-UP12 the file date %s (%s) is %s", (cell, order, iso) => {
    expect(toIsoDate(cell, order as "mdy" | "dmy")).toBe(iso);
  });

  it("INV-UP13 a month written several ways reads as YYYY-MM", () => {
    expect([toMonth("2026-09"), toMonth("2026-09-15")]).toEqual(["2026-09", "2026-09"]);
  });
});

describe("invoice rules: negative cases", () => {
  it.each([["abc"], ["1.2.3"], ["--5"], [""], [null], ["12e3"], ["RM 100"]])(
    "INV-UN01 %j is not an amount",
    (typed) => {
      expect(toMinor(typed)).toBeNull();
    },
  );

  it("INV-UN02 an amount too large to keep exact is not read (never rounded silently)", () => {
    expect(toMinor("99999999999999999")).toBeNull();
  });

  it.each([["-1"], ["100.01"], ["abc"], ["8%"]])("INV-UN03 %j is not a tax rate", (typed) => {
    expect(toBps(typed)).toBeNull();
  });

  it.each([["0"], ["-4.45"], ["abc"], [""]])("INV-UN04 %j is not a rate", (typed) => {
    expect(normRate(typed)).toBeNull();
  });

  it.each([["2026-02-30"], ["2026-13-01"], ["01/09/2026"], ["2026-9-1"], [""], [20260901]])(
    "INV-UN05 %j is not a date",
    (d) => {
      expect(isDate(d)).toBe(false);
    },
  );

  it.each([["2026-13"], ["2026-00"], ["26-09"], ["2026/09"]])("INV-UN06 %j is not a month", (m) => {
    expect(isMonth(m)).toBe(false);
  });

  it.each([
    ["a deleted invoice", { stage: "received", deletedAt: "2026-12-01" }, "to_be_paid", "", /Restore it first/],
    ["a stage that does not exist", { stage: "received" }, "archived", "", /Unknown stage/],
    ["Paid by hand", { stage: "to_be_paid" }, "paid", "", /cannot be moved to Paid by hand/],
    ["Undo approval with no reason", { stage: "to_be_paid" }, "pending_lead", "  ", /Please give a reason/],
    ["Reject with no reason", { stage: "pending_lead" }, "rejected", "", /Please give a reason/],
    ["Restore from the archive with no reason", { stage: "rejected" }, "pending_lead", "", /Please give a reason/],
    [
      "approving an incomplete invoice",
      { stage: "received", missing: ["Invoice date"] },
      "to_be_paid",
      "",
      /incomplete/,
    ],
    ["approving a rejected invoice directly", { stage: "rejected" }, "to_be_paid", "ok", /cannot be moved/],
    ["approving a Paid invoice again", { stage: "paid", paidFrom: "to_be_paid" }, "to_be_paid", "", /cannot be moved/],
  ])("INV-UN07 %s is refused", (_case, invoice, to, note, message) => {
    expect(checkMove(invoice, to, { note })).toMatch(message);
  });

  it("INV-UN08 a CJI3 line with no vendor in brackets, or another vendor, is not the invoice's", () => {
    expect(lineVendor("TriCipta AI - CA")).toBe("");
    expect(sameVendor({ name: "TriCipta AI - CA(AFED)" }, { partner: "IBM" })).toBe(false);
  });

  it("INV-UN09 a month span longer than five years is cut off, not run forever", () => {
    expect(monthsBetween("2026-01", "2040-01").length).toBeLessThanOrEqual(61);
    expect(monthsBetween("2026-05", "2026-01")).toEqual([]);
  });

  it("INV-UN10 a text with no Markdown table gives no sheets; an empty CSV gives no rows", () => {
    expect(parseMarkdownTables("# Notes\n\nNothing here.")).toEqual([]);
    expect(parseCsv("").filter((r) => r.some((c) => c))).toEqual([]); // one blank row at most, which readers skip
  });
});
