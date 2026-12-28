// The pure halves of the previous system's spreadsheet tests (server/finance-core.test.mjs: "spreadsheets:
// CSV, dates, and a CJI3 sheet read back in", "spreadsheets: a Payment Table read in as sanctioned amounts,
// and written out", "a sanctioned amount that covers several months"). Where they saved through the
// register, these build the record with build(), which the register uses; the expected figures are the
// same. The saving itself (duplicates, all-or-nothing) is tested with the database in step 3.
import { describe, expect, it, test } from "vitest";
import assert from "node:assert/strict";
import {
  build,
  monthsBetween,
  paymentTable,
  spreadOverMonths,
  DEFAULT_SETTINGS,
  type FinanceRecord,
  type RecordInput,
} from "./core";
import {
  ENTRY_HEADERS,
  SANCTIONED_HEADERS,
  entryInputs,
  entrySheet,
  parseCsv,
  parseMarkdownTables,
  paymentSheet,
  sanctionedInputs,
  tableIn,
  toCsv,
  toIsoDate,
  toMonth,
  type Cell,
} from "./sheets";

const S = DEFAULT_SETTINGS;
const base = { jdaId: "j1", jdaName: "JDA 1", projectId: "p1", projectCode: "AA", partner: "IBM" };
const made = (kind: "entry" | "sanctioned", input: RecordInput): FinanceRecord => {
  const { record, errors } = build(kind, input, null, S);
  assert.deepEqual(errors, []);
  return record;
};

test("spreadsheets: CSV, dates, and a CJI3 sheet read back in", () => {
  assert.deepEqual(parseCsv('a,"b,1","say ""hi"""\r\n\r\nx,y,z'), [["a", "b,1", 'say "hi"'], [""], ["x", "y", "z"]]);
  assert.equal(toCsv([["=SUM(A1)", { n: "-12.50" }, "a,b"]]), '\'=SUM(A1),-12.50,"a,b"');
  assert.equal(toIsoDate("10/27/2025"), "2025-10-27");
  assert.equal(toIsoDate("27/10/2025"), "2025-10-27");
  assert.equal(toIsoDate("08/10/2025", "dmy"), "2025-10-08");
  assert.equal(toMonth("Aug-25"), "2025-08");
  assert.equal(toMonth("2025-08-01"), "2025-08");

  const ctx = { jda: { id: "j1", name: "JDA 1" }, projects: [{ id: "p1", name: "AA" }], status: "paid" as const };
  const sheet: Cell[][] = [
    ["cji3 example"],
    [],
    [
      "WBS Element",
      "CO Object Name",
      "Cost Element",
      "Name",
      "Transaction Currency",
      "Value TranCurr",
      "Posting Date",
      "Document Date",
      "Val/COArea Crcy(after tax in ringgit)",
      "Reference(invoice name)",
      "Remarks",
      "Forex",
    ],
    [
      "W-1",
      "AA",
      "52999900",
      "TriCipta AI - AA(IBM)",
      "USD",
      "175,680.36",
      "10/27/2025",
      "10/08/2025",
      "844,286.44",
      "IN-25-0423-BF",
      "first",
      "",
    ],
    ["W-1", "AA", "52999900", "TriCipta AI - AA(IBM)", "MYR", "1000", "10/27/2025", "10/08/2025", "", "IN-2", "", ""],
    ["W-1", "ZZ", "52999900", "TriCipta AI - ZZ(IBM)", "MYR", "1000", "10/27/2025", "10/08/2025", "", "IN-3", "", ""],
  ];
  const read = entryInputs(tableIn([{ name: "Sheet1", rows: sheet }], ENTRY_HEADERS)!, ctx);
  assert.equal(read[2].error, 'No project "ZZ" in JDA 1');
  const records = read.filter((r) => !r.error).map((r) => made("entry", r.input));
  const first = records[0];
  // The file's own MYR figure is kept: 844,286.44 taxed, 781,746.70 before tax, and the rate those imply.
  assert.deepEqual(
    [
      first.partner,
      first.documentDate,
      first.month,
      first.status,
      first.netMinor,
      first.netMyrMinor,
      first.grossMyrMinor,
      first.rate,
      first.sap?.wbsElement,
    ],
    ["IBM", "2025-10-08", "2025-10", "paid", 17568036, 78174670, 84428644, "4.4498241", "W-1"],
  );
  // the export imports back unchanged
  const back = entryInputs(
    tableIn([{ name: "CJI3", rows: parseCsv(toCsv(entrySheet(records))) }], ENTRY_HEADERS)!,
    ctx,
  );
  assert.deepEqual(
    back.map((r) => {
      const rec = made("entry", r.input);
      return [rec.netMinor, rec.netMyrMinor, rec.grossMyrMinor, rec.rate];
    }),
    [
      [17568036, 78174670, 84428644, "4.4498241"],
      [100000, 100000, 108000, "1"],
    ],
  );
});

test("spreadsheets: a Payment Table read in as sanctioned amounts, and written out", () => {
  const ctx = { jda: { id: "j1", name: "JDA 1" }, projects: [{ id: "p1", name: "AA" }] };
  const sheet: Cell[][] = [
    ["payment table example"],
    [],
    [
      "ID",
      "Month (PT)",
      "Partner",
      "Project",
      "PT Amount (Original Currency)",
      "PT Amount (MYR)",
      "w TAX",
      "Invoice",
      "Remarks",
    ],
    ["IBM-2508", "Aug-25", "IBM", "AA", "", "813,000.00", "878,040.00", "IN-25-0423-BF", "as agreed"],
    ["", "", "", "", "", "", "", "IN-25-0424-BF", ""],
  ];
  const read = sanctionedInputs(tableIn([{ name: "PT", rows: sheet }], SANCTIONED_HEADERS)!, ctx);
  assert.equal(read.length, 1); // the second line only lists another invoice
  const sanctioned = [made("sanctioned", read[0].input)];
  const paid = made("entry", {
    ...base,
    invoiceNo: "IN-25-0423-BF",
    documentDate: "2025-08-14",
    currency: "MYR",
    amount: "781,746.70",
    status: "paid",
  });
  const rows = paymentTable(sanctioned, [paid]);
  assert.deepEqual(
    [rows[0].id, rows[0].ptMyrMinor, rows[0].withTaxMinor, rows[0].actualMinor, rows[0].varianceMinor],
    ["IBM-2508", 81300000, 87804000, 84428644, -3375356],
  );
  assert.equal(
    toCsv(paymentSheet(rows)).split("\r\n")[1],
    "IBM-2508,2025-08,IBM,AA,813000.00,813000.00,878040.00,IN-25-0423-BF,781746.70,781746.70,844286.44,844286.44,-33753.56,Under sanctioned,as agreed,MYR,MYR,Paid,844286.44,33753.56,",
  );
});

test("a sanctioned amount that covers several months", () => {
  assert.deepEqual(monthsBetween("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(monthsBetween("2026-02", "2026-01"), []);
  assert.deepEqual(monthsBetween("2020-01", "2026-01"), []); // more than five years: refused
  const one = { ...base, month: "2025-11", currency: "MYR", amount: "1,000.00", description: "Phase 1" };
  assert.deepEqual(spreadOverMonths(one, "", true), [one]); // no last month: a single record, as before
  assert.deepEqual(
    spreadOverMonths(one, "2026-01", false).map((r) => [r.month, r.amount]),
    [
      ["2025-11", "1,000.00"],
      ["2025-12", "1,000.00"],
      ["2026-01", "1,000.00"],
    ],
  );
  // MYR 1,000.00 over 3 months: 333.33 each leaves one sen, which goes to the first month. 333.34 + 333.33 + 333.33 = 1,000.00
  const split = spreadOverMonths(one, "2026-01", true);
  assert.deepEqual(
    split.map((r) => [r.month, r.amount]),
    [
      ["2025-11", "333.34"],
      ["2025-12", "333.33"],
      ["2026-01", "333.33"],
    ],
  );
  assert.equal(split[1].description, "Phase 1 (month 2 of 3, 2025-11 to 2026-01)");
  const records = split.map((input) => made("sanctioned", input));
  assert.deepEqual(
    records.map((r) => [r.month, r.netMyrMinor, r.grossMyrMinor]),
    [
      ["2025-11", 33334, 36001],
      ["2025-12", 33333, 36000],
      ["2026-01", 33333, 36000],
    ],
  );
  assert.deepEqual(
    paymentTable(records, []).map((r) => r.id),
    ["IBM-2511", "IBM-2512", "IBM-2601"], // each month has its own Payment Table row
  );
});

test("a spread is at most 60 months (the previous system let 61 through: reviews LOG-24)", () => {
  assert.equal(monthsBetween("2021-01", "2025-12").length, 60);
  assert.deepEqual(monthsBetween("2021-01", "2026-01"), []);
});

test("a Paid invoice counts what CJI3 paid against it (paidMinor), when that is recorded", () => {
  const inv = made("entry", {
    ...base,
    invoiceNo: "X",
    documentDate: "2025-08-14",
    currency: "MYR",
    amount: "1000",
    status: "paid",
  });
  assert.equal(paymentTable([], [inv])[0].actualMinor, 108000); // recorded before: its own taxed amount
  assert.equal(paymentTable([], [{ ...inv, paidMinor: 107950 }])[0].actualMinor, 107950); // confirmed by hand 50 sen short
});

describe("Markdown tables (the weekly files)", () => {
  it("reads every table, named by the heading above it, and leaves the rest of the file alone", () => {
    const md = [
      "# Invoice tracking, week 47",
      "",
      "Some notes | that are not a table.",
      "",
      "## Microsoft List",
      "",
      "| Invoice No | Vendor | Amount (MYR) | JDA | Supporting documents |",
      "| :--- | --- | ---: | :-: | --- |",
      "| INV-001 | **Acme Sdn Bhd** | 1,234.50 | JDA 3 | [Invoice](https://x.sharepoint.com/a_b.pdf), [PO](https://x.sharepoint.com/po.pdf) |",
      "| INV-002 | Pipe \\| Co | 99.00 | JDA 1 | line one<br>line two |",
      "",
      "```",
      "| not | a | table |",
      "| --- | --- | --- |",
      "```",
      "",
      "Vendor | Amount",
      "--- | ---",
      "`A|B` | 5",
    ].join("\n");
    const sheets = parseMarkdownTables(md);
    expect(sheets.map((s) => s.name)).toEqual(["Microsoft List", "Microsoft List (2)"]);
    expect(sheets[0].rows).toEqual([
      ["Invoice No", "Vendor", "Amount (MYR)", "JDA", "Supporting documents"],
      [
        "INV-001",
        "Acme Sdn Bhd",
        "1,234.50",
        "JDA 3",
        "[Invoice](https://x.sharepoint.com/a_b.pdf)\n[PO](https://x.sharepoint.com/po.pdf)",
      ],
      ["INV-002", "Pipe | Co", "99.00", "JDA 1", "line one\nline two"],
    ]);
    expect(sheets[1].rows).toEqual([
      ["Vendor", "Amount"],
      ["A|B", "5"],
    ]);
  });

  it("keeps empty cells in their place, so columns do not shift", () => {
    const [sheet] = parseMarkdownTables("| a | b | c |\n|---|---|---|\n| 1 |  | 3 |\n| | 2 | |");
    expect(sheet.rows).toEqual([
      ["a", "b", "c"],
      ["1", "", "3"],
      ["", "2", ""],
    ]);
  });

  it("finds no table in plain text", () => {
    expect(parseMarkdownTables("# Notes\n\nNothing | here\nat all")).toEqual([]);
  });
});
