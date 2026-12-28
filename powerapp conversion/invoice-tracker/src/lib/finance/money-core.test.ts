// Ported from the previous system (server/finance-core.test.mjs), assertions unchanged: the figures worked out by hand
// there must come out the same here. Tests that need the database move over in step 3.
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  toMinor,
  fmt,
  money,
  ringgit,
  normRate,
  convert,
  impliedRate,
  perUnit,
  percentage,
  toBps,
  fromBps,
  beforeTax,
  roundDiv,
} from "./money";
import { amounts, build, paymentTable, tableTotals, rowId, DEFAULT_SETTINGS, type FinanceRecord } from "./core";
import { tableIn, entryInputs, dateOrder, tableEnd, ENTRY_HEADERS } from "./sheets";

const S = DEFAULT_SETTINGS;
const base = { jdaId: "j1", jdaName: "JDA 1", projectId: "p1", projectCode: "AA", partner: "IBM" };
const invoice = (over = {}) => ({
  ...base,
  invoiceNo: "IN-25-0423-BF",
  documentDate: "2025-08-14",
  currency: "MYR",
  amount: "1000.00",
  ...over,
});

test("an invoice in another currency needs no rate: it stays in its currency, and has no MYR until CJI3 pays it", () => {
  const usd = { ...invoice({ currency: "USD", amount: "1000.00", taxRate: "8" }), month: "", projectCode: "AA" };
  const { record, errors } = build("entry", usd, null, S);
  assert.deepEqual(errors, []);
  assert.deepEqual([record.netMinor, record.grossMinor, record.grossMyrMinor, record.rate], [100000, 108000, 0, null]);
  // the List's total with tax is kept to the cent
  assert.equal(build("entry", { ...usd, gross: "1080.01" }, null, S).record.grossMinor, 108001);
  // an MYR invoice: the same figure as its taxed MYR
  const myr = build("entry", { ...usd, currency: "MYR" }, null, S).record;
  assert.deepEqual([myr.grossMinor, myr.grossMyrMinor], [108000, 108000]);
});

test("amounts are whole minor units, parsed and printed without floating point", () => {
  assert.equal(toMinor("813,000.00"), 81300000);
  assert.equal(toMinor(175680.36, "USD"), 17568036);
  assert.equal(toMinor(0.1 + 0.2), 30); // 0.30000000000000004 is still 30 sen
  assert.equal(toMinor("1500", "JPY"), 1500); // yen has no minor unit
  assert.equal(toMinor("abc"), null);
  assert.equal(toMinor(""), null);
  assert.equal(fmt(81300000), "813,000.00");
  assert.equal(fmt(-3375356), "-33,753.56");
  assert.equal(fmt(5), "0.05");
  assert.equal(money(1500, "JPY"), "JPY 1,500");
  assert.equal(fmt(81300000, "MYR", true), "813000.00");
  assert.equal(ringgit(87804050), "RM 878,041"); // 878,040.50 rounds up, half away from zero
});

test("one rounding rule: half away from zero", () => {
  assert.equal(roundDiv(5n, 10n), 1n);
  assert.equal(roundDiv(-5n, 10n), -1n);
  assert.equal(roundDiv(4n, 10n), 0n);
  assert.equal(toMinor("2.345"), 235);
  assert.equal(toMinor("-2.345"), -235);
  assert.equal(percentage(1006, 800), 80); // 8% of 10.06 = 0.8048 -> 0.80
  assert.equal(percentage(1069, 800), 86); // 8% of 10.69 = 0.8552 -> 0.86
  assert.equal(percentage(625, 800), 50); // 8% of 6.25 = 0.50 exactly
  assert.equal(percentage(1875, 600), 113); // 6% of 18.75 = 1.125 -> 1.13 (the half goes up)
});

test("tax rate and exchange rate are kept exactly as entered", () => {
  assert.equal(toBps("8"), 800);
  assert.equal(toBps("8.5"), 850);
  assert.equal(toBps("101"), null);
  assert.equal(fromBps(800), "8");
  assert.equal(fromBps(850), "8.5");
  assert.equal(normRate("4.4498240"), "4.449824");
  assert.equal(normRate("0"), null);
  assert.equal(normRate("x"), null);
  assert.equal(perUnit("2.5845", 100), "0.025845"); // Bank Negara quotes yen per 100
  // 100.00 USD at 4.7 = 470.00 MYR; 1,000 JPY at 0.031 = 31.00 MYR; 0.01 USD at 4.449824 = 0.04449824 -> 0.04
  assert.equal(convert(10000, "USD", "4.7"), 47000);
  assert.equal(convert(1000, "JPY", "0.031"), 3100);
  assert.equal(convert(1, "USD", "4.449824"), 4);
  assert.equal(impliedRate(10000, "USD", 47000), "4.7");
});

test("the Payment Table example from the brief: original -> MYR -> taxed MYR", () => {
  // Sanctioned side: PT Amount (MYR) 813,000.00, w TAX 878,040.00 (tax 65,040.00).
  assert.deepEqual(amounts({ currency: "MYR", netMinor: 81300000, rate: "1", taxRateBps: 800 }), {
    netMyrMinor: 81300000,
    taxMyrMinor: 6504000,
    grossMyrMinor: 87804000,
  });
  // Invoice side: CJI3 (MYR) after tax is 844,286.44. Before tax that is 781,746.70 (844,286.44 / 1.08 = 781,746.7037),
  // and 781,746.70 + 8% (62,539.736 -> 62,539.74) is 844,286.44 again.
  assert.equal(beforeTax(84428644, 800), 78174670);
  assert.deepEqual(amounts({ currency: "MYR", netMinor: 78174670, rate: "1", taxRateBps: 800 }), {
    netMyrMinor: 78174670,
    taxMyrMinor: 6253974,
    grossMyrMinor: 84428644,
  });
});

test("hand-worked foreign invoices", () => {
  // USD 12,345.67 at 4.2150: 52,036.99905 -> MYR 52,037.00; 8% = 4,162.96; taxed 56,199.96
  assert.deepEqual(amounts({ currency: "USD", netMinor: 1234567, rate: "4.2150", taxRateBps: 800 }), {
    netMyrMinor: 5203700,
    taxMyrMinor: 416296,
    grossMyrMinor: 5619996,
  });
  // SGD 9,999.99 at 3.2817: 32,816.967183 -> MYR 32,816.97; 8% = 2,625.3576 -> 2,625.36; taxed 35,442.33
  assert.deepEqual(amounts({ currency: "SGD", netMinor: 999999, rate: "3.2817", taxRateBps: 800 }), {
    netMyrMinor: 3281697,
    taxMyrMinor: 262536,
    grossMyrMinor: 3544233,
  });
  // JPY 1,250,000 at 0.025845: MYR 32,306.25; 8% = 2,584.50; taxed 34,890.75
  assert.deepEqual(amounts({ currency: "JPY", netMinor: 1250000, rate: "0.025845", taxRateBps: 800 }), {
    netMyrMinor: 3230625,
    taxMyrMinor: 258450,
    grossMyrMinor: 3489075,
  });
});

test("a record is validated before it is stored", () => {
  const bad = build(
    "entry",
    {
      ...base,
      invoiceNo: "",
      documentDate: "2025-02-30",
      currency: "USD",
      amount: "-5",
      rate: "0",
      taxRate: "120",
      fileUrl: "javascript:alert(1)",
    },
    null,
    S,
  );
  for (const part of [
    "Invoice number is required",
    "Invoice date must be a valid date",
    "Amount must be a positive number",
    "Tax rate",
    "File link",
    "Payment month",
  ]) {
    assert.ok(
      bad.errors.some((e) => e.includes(part)),
      `expected an error about: ${part}`,
    );
  }
  // an invoice needs no rate (2026-12-08); a sanctioned amount in another currency still does
  assert.ok(!bad.errors.some((e) => e.includes("Rate to MYR")));
  assert.ok(
    build("sanctioned", { ...base, month: "2025-09", currency: "USD", amount: "100" }, null, S).errors.some((e) =>
      e.includes("Rate to MYR"),
    ),
  );
  const long = build(
    "entry",
    invoice({
      invoiceNo: "X".repeat(201),
      partner: "P".repeat(41),
      remarks: "r".repeat(1001),
      amount: "9999999999999",
      sap: { name: "n".repeat(201) },
    }),
    null,
    S,
  );
  assert.deepEqual(long.errors, [
    "Amount is too large",
    "Partner is too long (40 characters at most)",
    "Invoice number is too long (200 characters at most)",
    "Remarks is too long (1000 characters at most)",
    "SAP: Name is too long (200 characters at most)",
  ]);
  const ok = build("entry", invoice({ currency: "USD", amount: "175,680.36", rate: "4.449824" }), null, S);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.record.month, "2025-08"); // taken from the invoice date
  assert.equal(ok.record.status, "pending");
  assert.equal(ok.record.taxRateBps, 800); // the rate in force when it was entered
  assert.equal(ok.record.netMinor, 17568036);
  assert.equal(ok.record.netMyrMinor, 78174668); // 175,680.36 x 4.449824 = 781,746.68225...
  assert.equal(ok.record.grossMyrMinor, 78174668 + 6253973);
});

test("Payment Table: rows by project, partner and month; only paid invoices are actual", () => {
  const s = (over: Partial<FinanceRecord>) =>
    ({
      ...base,
      id: "s" + Math.random(),
      currency: "MYR",
      netMinor: 0,
      netMyrMinor: 0,
      grossMyrMinor: 0,
      remarks: "",
      ...over,
    }) as unknown as FinanceRecord;
  const sanctioned = [
    s({ month: "2025-08", netMinor: 81300000, netMyrMinor: 81300000, grossMyrMinor: 87804000 }),
    s({ month: "2025-09", netMinor: 10000000, netMyrMinor: 10000000, grossMyrMinor: 10800000 }),
    s({ month: "2025-09", netMinor: 5000000, netMyrMinor: 5000000, grossMyrMinor: 5400000 }), // added later: the row adds them up
    s({ month: "2025-10", netMinor: 10000000, netMyrMinor: 10000000, grossMyrMinor: 10800000, deletedAt: "x" }),
  ];
  const e = (over: Partial<FinanceRecord>) =>
    ({ ...base, id: "e" + Math.random(), currency: "MYR", status: "paid", ...over }) as unknown as FinanceRecord;
  const entries = [
    e({ invoiceNo: "A", month: "2025-08", grossMyrMinor: 84428644, partner: "ibm " }), // same partner, typed differently
    e({ invoiceNo: "B", month: "2025-09", grossMyrMinor: 16200000 }),
    e({ invoiceNo: "C", month: "2025-09", grossMyrMinor: 500000, status: "approved" }), // invoiced, not paid
    e({ invoiceNo: "D", month: "2025-09", grossMyrMinor: 900000, status: "rejected" }),
    e({ invoiceNo: "E", month: "2025-09", grossMyrMinor: 700000, deletedAt: "x" }),
    e({ invoiceNo: "F", month: "2025-11", grossMyrMinor: 100000, partner: "TAI" }), // nothing sanctioned for it
  ];
  const rows = paymentTable(sanctioned, entries);
  assert.deepEqual(
    rows.map((r) => [r.id, r.withTaxMinor, r.invoicedMinor, r.actualMinor, r.varianceMinor, r.flag]),
    [
      ["IBM-2508", 87804000, 84428644, 84428644, -3375356, "under"], // 844,286.44 - 878,040.00 = -33,753.56
      ["IBM-2509", 16200000, 16700000, 16200000, 0, "within"],
      ["TAI-2511", 0, 100000, 100000, 100000, "over"],
    ],
  );
  assert.equal(rows[1].invoices.length, 2); // every figure traces to its invoices (not the rejected one)
  assert.deepEqual(tableTotals(rows), {
    sanctionedMinor: 104004000,
    invoicedMinor: 101228644,
    actualMinor: 100728644,
    remainingMinor: 3275356,
  });
  assert.equal(rowId("AA", "IBM", "2025-08"), "IBM-2508");

  // a part payment on an approved invoice counts as paid (owner, 2026-12-07); on one not approved, it does not
  const part = paymentTable(sanctioned, [
    ...entries,
    e({ invoiceNo: "G", month: "2025-09", grossMyrMinor: 300000, status: "approved", partPaidMinor: 120000 }),
    e({ invoiceNo: "H", month: "2025-09", grossMyrMinor: 300000, status: "pending", partPaidMinor: 50000 }),
  ]);
  assert.equal(part[1].actualMinor, 16200000 + 120000);

  // owner, 2026-12-08: what was paid counts in the month CJI3 paid it; an invoice counts as invoiced in its own
  // month, whether or not anything was sanctioned or paid there
  const later = paymentTable(
    [],
    [
      // dated November, paid in two parts: 3,000 posted in November and 2,400 in January
      e({
        invoiceNo: "P",
        month: "2025-11",
        grossMyrMinor: 540000,
        paidByMonth: { "2025-11": 300000, "2026-01": 240000 },
      }),
      // paid before paidByMonth was kept: in the month it was paid
      e({ invoiceNo: "Q", month: "2025-11", grossMyrMinor: 100000, paidMinor: 100000, paidMonth: "2025-12" }),
      // approved, not paid, nothing sanctioned: still counted as invoiced
      e({ invoiceNo: "R", month: "2025-12", grossMyrMinor: 70000, status: "approved" }),
    ],
  );
  assert.deepEqual(
    later.map((r) => [r.month, r.invoicedMinor, r.actualMinor]),
    [
      ["2025-11", 640000, 300000],
      ["2025-12", 70000, 100000],
      ["2026-01", 0, 240000],
    ],
  );
});

test("import: the date order is detected, said, and can be set by hand; a blank line ends the table and is reported", () => {
  const head = [
    "Reference(invoice name)",
    "CO Object Name",
    "Partner",
    "Transaction Currency",
    "Value TranCurr",
    "Document Date",
  ];
  const row = (no: string, date: string) => [no, "AA", "IBM", "MYR", "100", date];
  const ctx = { jda: { id: "j1", name: "JDA 1" }, projects: [{ id: "p1", name: "AA" }], status: "pending" as const };
  const sheet = [
    ["CJI3 export"],
    head,
    row("A", "03/04/2026"),
    row("B", "05/06/2026"),
    [],
    ["", "", ""],
    row("C", "07/08/2026"),
    ["Total", "", "", "", "300"],
  ];
  const rows = tableIn([{ name: "S", rows: sheet }], ENTRY_HEADERS)!;
  assert.equal(rows.length, 2);
  assert.deepEqual(tableEnd(rows), { blankLine: 5, after: 2 }); // two more lines with something in them lie under the blank one
  assert.deepEqual(tableEnd(tableIn([{ name: "S", rows: sheet.slice(0, 4) }], ENTRY_HEADERS)!), {
    blankLine: 0,
    after: 0,
  });
  assert.deepEqual(dateOrder(["03/04/2026", "05/06/2026"]), { order: "mdy", sure: false }); // could be either: month first is only a guess
  assert.deepEqual(dateOrder(["03/04/2026", "25/06/2026"]), { order: "dmy", sure: true });
  assert.deepEqual(dateOrder(["03/25/2026"]), { order: "mdy", sure: true });
  assert.deepEqual(dateOrder(["2026-04-03", ""]), { order: "mdy", sure: true }); // nothing to decide
  assert.deepEqual(
    entryInputs(rows, ctx).map((r) => r.input.documentDate),
    ["2026-03-04", "2026-05-06"],
  );
  assert.deepEqual(
    entryInputs(rows, { ...ctx, order: "dmy" }).map((r) => r.input.documentDate),
    ["2026-04-03", "2026-06-05"],
  );
});
