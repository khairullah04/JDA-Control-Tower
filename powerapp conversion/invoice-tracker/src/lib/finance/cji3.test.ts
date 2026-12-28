// Ported from the previous system (server/cji3.test.mjs), assertions unchanged: the figures worked out by hand
// there must come out the same here. Tests that need the database move over in step 3.
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  readCji3,
  planCji3,
  amountOf,
  COLUMNS,
  inGroup,
  candidatesFor,
  lineId,
  lineMyr,
  paidAgainst,
  type Cji3Line,
} from "./cji3";
import { paymentTable, tableTotals, type FinanceRecord } from "./core";
import type { Sheet } from "./sheets";

// The real export's headings, the last one as SAP writes it.
const HEAD = COLUMNS.map(([, label]) => label).map((l) =>
  l === "Forex"
    ? "Forex Confidential - For PETRONAS Staff Only&1#\\x000D\\"
    : l === "Val/COArea Crcy"
      ? "Val/COArea Crcy"
      : l,
);
const line = (over: Record<string, string> = {}) => {
  const v: Record<string, string> = {
    "WBS Element": "C-26-001",
    "CO Object Name": "CA",
    "Cost Element": "52999900",
    "Cost element descr.": "Contract services",
    Name: "TriCipta AI - CA(IBM)",
    "Object Currency": "MYR",
    "Value in Obj. Crcy": "1,000.00",
    "Document Type": "KR",
    "Fiscal Year": "2026",
    Period: "9",
    "Posting Date": "09/15/2026",
    "Document Date": "09/01/2026",
    "Recovery Indicator": "",
    "User Name": "AINA",
    "Transaction Currency": "MYR",
    "Value TranCurr": "1,000.00",
    "Document Header Text": "IBM Sep",
    "Val/COArea Crcy": "1,080.00",
    "Created on": "09/15/2026",
    Reference: "INV-CA-101",
    Remarks: "",
    Forex: "",
    ...over,
  };
  return COLUMNS.map(([, label]) => v[label]);
};
const file = (...rows: string[][]): Sheet[] => [{ name: "Sheet1", rows: [["CJI3 export"], [], HEAD, ...rows] }];
// The store, as far as planning goes: the lines already in, each with an id.
const store = () => {
  let n = 0;
  const lines: (Cji3Line & { id: string })[] = [];
  return { lines, put: (list: Cji3Line[]) => list.forEach((l) => lines.push({ ...l, id: `l${++n}` })) };
};
const upload = (s: ReturnType<typeof store>, sheets: Sheet[]) => {
  const read = readCji3(sheets),
    plan = planCji3(s.lines, read.lines);
  s.put(plan.add);
  return { read, plan };
};

test("a file is read: the 22 columns, dates, amounts (negative ones too), the Forex heading as SAP writes it", () => {
  const { lines, malformed, missing } = readCji3(
    file(
      line(),
      line({ Reference: "INV-CA-102", "Value TranCurr": "(250.00)", Forex: "4.45", "Transaction Currency": "usd" }),
    ),
  );
  assert.deepEqual([missing, malformed], [[], []]);
  assert.deepEqual(
    [
      lines[0].postingDate,
      lines[0].documentDate,
      lines[0].valueTranMinor,
      lines[0].valueCoAreaMinor,
      lines[0].wbs,
      lines[0].line,
    ],
    ["2026-09-15", "2026-09-01", 100000, 108000, "C-26-001", 4],
  );
  assert.deepEqual([lines[1].valueTranMinor, lines[1].forex, lines[1].currency], [-25000, "4.45", "USD"]);
  assert.deepEqual([amountOf("1,000.00-"), amountOf("-5"), amountOf("x"), amountOf("")], [-100000, -500, null, null]);
});

test("the same file uploaded again adds nothing", () => {
  const s = store(),
    sheets = file(line(), line({ Reference: "INV-CA-102" }));
  assert.equal(upload(s, sheets).plan.add.length, 2);
  const again = upload(s, sheets).plan;
  assert.deepEqual([again.add.length, again.skip.length, again.update.length, s.lines.length], [0, 2, 0, 2]);
});

test("overlapping files: only the new lines are added; a line whose other columns changed is updated", () => {
  const s = store();
  upload(s, file(line(), line({ Reference: "INV-CA-102" })));
  const next = upload(
    s,
    file(
      line({ Remarks: "paid by TT", "Val/COArea Crcy": "1,081.00" }),
      line({ Reference: "INV-CA-102" }),
      line({ Reference: "INV-CA-103" }),
    ),
  ).plan;
  assert.deepEqual([next.add.map((l) => l.reference), next.skip.length, next.update.length], [["INV-CA-103"], 1, 1]);
  assert.deepEqual(
    next.update[0].changes.map((c) => [c.field, c.old, c.new]),
    [
      ["Remarks", "", "paid by TT"],
      ["Val/COArea Crcy", "1,080.00", "1,081.00"],
    ],
  );
  assert.equal(s.lines.length, 3);
});

test("identical lines in one file are kept apart; a later file with one more adds just that one", () => {
  const s = store();
  assert.equal(upload(s, file(line(), line())).plan.add.length, 2); // two real, identical payments
  assert.equal(upload(s, file(line(), line())).plan.add.length, 0);
  const third = upload(s, file(line(), line(), line())).plan;
  assert.deepEqual([third.add.length, third.add[0].occurrence], [1, 3]);
});

test("the key ignores case and spaces in Reference, and a different amount or date is a different line", () => {
  const s = store();
  upload(s, file(line()));
  assert.equal(upload(s, file(line({ Reference: "inv-ca-101 " }))).plan.add.length, 0);
  assert.equal(upload(s, file(line({ "Value TranCurr": "1,000.01" }))).plan.add.length, 1);
  assert.equal(upload(s, file(line({ "Posting Date": "09/16/2026" }))).plan.add.length, 1);
});

test("malformed rows are reported by line number and not imported; the rest go in", () => {
  const { lines, malformed } = readCji3(
    file(
      line(),
      line({ "WBS Element": "" }),
      line({ "Value TranCurr": "n/a" }),
      line({ "Posting Date": "31/31/2026" }),
      line({ "Transaction Currency": "" }),
    ),
  );
  assert.equal(lines.length, 1);
  assert.deepEqual(
    malformed.map((m) => m.line),
    [5, 6, 7, 8],
  );
  assert.match(malformed[0].why, /no WBS Element/);
  assert.match(malformed[1].why, /Value TranCurr "n\/a" is not a number/);
  assert.match(malformed[2].why, /Posting Date .* is not a date/);
});

test("a file missing a required column is refused whole, saying which", () => {
  const without = (label: string) => [
    { name: "S", rows: [HEAD.filter((h) => h !== label), line().filter((_, i) => HEAD[i] !== label)] },
  ];
  const r = readCji3(without("Reference"));
  assert.deepEqual([r.lines.length, r.missing], [0, ["Reference"]]);
  assert.deepEqual(readCji3(without("Remarks")).missing, []); // an optional column may be absent
  assert.equal(readCji3([{ name: "S", rows: [["nothing like a CJI3 sheet"]] }]).missing.length, 8);
});

test("a CJI3 file's Payment Table (JDA 1 + JDA 2) is exactly JDA 1's rows and JDA 2's rows, by the same rules", async () => {
  const rec = (jda: string, project: string, month: string, gross: number, status?: string) =>
    ({
      jdaId: jda,
      jdaName: jda === "j1" ? "JDA 1" : jda === "j2" ? "JDA 2" : "JDA 3",
      projectId: project,
      projectCode: project,
      partner: "IBM",
      month,
      netMyrMinor: gross,
      grossMyrMinor: gross,
      status,
    }) as unknown as FinanceRecord;
  const sanctioned = [
    rec("j1", "AA", "2026-09", 100000),
    rec("j2", "BA", "2026-09", 50000),
    rec("j3", "CA", "2026-09", 70000),
  ];
  const entries = [
    rec("j1", "AA", "2026-09", 108000, "paid"),
    rec("j2", "BA", "2026-09", 20000, "approved"),
    rec("j3", "CA", "2026-09", 70000, "paid"),
  ];
  const group = (r: FinanceRecord) => inGroup("jda12", r.jdaName),
    only = (id: string) => (r: FinanceRecord) => r.jdaId === id;
  const combined = paymentTable(sanctioned.filter(group), entries.filter(group));
  const apart = [
    ...paymentTable(sanctioned.filter(only("j1")), entries.filter(only("j1"))),
    ...paymentTable(sanctioned.filter(only("j2")), entries.filter(only("j2"))),
  ];
  assert.deepEqual(
    combined.map((r) => [r.id, r.actualMinor, r.varianceMinor, r.flag]).sort(),
    apart.map((r) => [r.id, r.actualMinor, r.varianceMinor, r.flag]).sort(),
  );
  assert.deepEqual(tableTotals(combined), {
    sanctionedMinor: 150000,
    invoicedMinor: 128000,
    actualMinor: 108000,
    remainingMinor: 42000,
  });
  assert.ok(combined.every((r) => r.jdaId !== "j3"));
});

/* ---------- Matching helpers (tested through the register in the previous system) ---------- */

test("a line's candidate invoices: its file's JDAs, by Reference (case and spaces ignored), never rejected or deleted", () => {
  const inv = (no: string, over: Record<string, unknown> = {}) => ({
    jdaName: "JDA 3",
    invoiceNo: no,
    projectCode: "CA",
    status: "approved",
    ...over,
  });
  const invoices = [
    inv("INV-CA-101"),
    inv("inv ca-101", { jdaName: "JDA 1" }), // other file's JDA
    inv("INV-CA-102", { status: "rejected" }),
    inv("INV-CA-103", { deletedAt: "x" }),
    inv("INV-CA-104"),
    inv("INV-CA-104", { projectCode: "CB" }),
  ];
  const l = (reference: string, coObject = "") => ({ reference, group: "jda3", coObject });
  assert.deepEqual(candidatesFor(l("inv-ca-101"), invoices), [invoices[0]]);
  assert.deepEqual(candidatesFor(l("INV-CA-102"), invoices), []);
  assert.deepEqual(candidatesFor(l("INV-CA-103"), invoices), []);
  assert.deepEqual(candidatesFor(l(""), invoices), []);
  assert.equal(candidatesFor(l("INV-CA-104"), invoices).length, 2); // several: left for a person
  assert.deepEqual(candidatesFor(l("INV-CA-104", "CB"), invoices), [invoices[5]]); // CO Object Name narrows it
});

test("amounts are compared to the sen, with no tolerance (owner, 2026-10-27)", () => {
  assert.equal(paidAgainst(108000, 108000), "equal");
  assert.equal(paidAgainst(108000, 108001), "more"); // one sen over is not paid
  assert.equal(paidAgainst(108000, 107999), "less");
  assert.equal(paidAgainst(108000, NaN), "unknown");
  assert.equal(lineMyr({ valueCoAreaMinor: 108000, currency: "USD", valueTranMinor: 23000 }), 108000);
  assert.equal(lineMyr({ valueCoAreaMinor: null, currency: "MYR", valueTranMinor: 108000 }), 108000);
  assert.equal(lineMyr({ valueCoAreaMinor: null, currency: "USD", valueTranMinor: 23000 }), null); // cannot be compared
});

test("a line's id is made from its key, the same every time, so one line is never stored twice", () => {
  const a = lineId("C-26-001|INV-CA-101|2026-09-15|2026-09-01|KR|52999900|MYR|100000#1");
  assert.equal(a, lineId("C-26-001|INV-CA-101|2026-09-15|2026-09-01|KR|52999900|MYR|100000#1"));
  assert.notEqual(a, lineId("C-26-001|INV-CA-101|2026-09-15|2026-09-01|KR|52999900|MYR|100000#2"));
  assert.match(a, /^c[0-9a-z]+$/);
});

/* ---------- Fixes from the review of the previous system ---------- */
test("a blank row in the file no longer hides the lines under it (reviews LOG-07)", () => {
  const r = readCji3(
    file(line({ Reference: "A-1" }), [], line({ Reference: "A-2" }), ["", ""], line({ Reference: "A-3" })),
  );
  assert.deepEqual(
    r.lines.map((l) => l.reference),
    ["A-1", "A-2", "A-3"],
  );
  assert.deepEqual(r.malformed, []);
});

test("a file group's date order is kept, and a file that proves the other order is refused (reviews LOG-06)", () => {
  // 13/09/2026 can only be day first: this file proves "dmy"
  const dayFirst = readCji3(file(line({ "Posting Date": "13/09/2026", "Document Date": "01/09/2026" })));
  assert.deepEqual(dayFirst.dates, { order: "dmy", proven: true });
  assert.equal(dayFirst.lines[0].documentDate, "2026-09-01");
  // a later file whose dates could be read either way is read the group's way, so the same line keeps the same key
  const ambiguous = line({ "Posting Date": "05/09/2026", "Document Date": "01/09/2026" });
  assert.equal(readCji3(file(ambiguous), { order: "dmy" }).lines[0].postingDate, "2026-09-05");
  assert.equal(readCji3(file(ambiguous)).lines[0].postingDate, "2026-05-09"); // (alone it would be read month first)
  // a file that proves the other order is refused whole
  const conflict = readCji3(file(line({ "Posting Date": "09/15/2026" })), { order: "dmy" });
  assert.deepEqual([conflict.lines.length, conflict.dateConflict !== ""], [0, true]);
});
