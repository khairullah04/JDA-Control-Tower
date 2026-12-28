// The rules of the invoice register and the Payment Tables: how a record's three amounts are worked
// out, what makes a record valid, how records roll up into a Payment Table, and what an edit changed.
// Pure functions, shared by the browser and the server.
// Ported unchanged from the previous system (web/control-tower/invoices/js/finance/core.js).
import {
  beforeTax,
  convert,
  fmt,
  fromBps,
  impliedRate,
  money,
  normRate,
  percentage,
  toBps,
  toMinor,
  type Currency,
  type Minor,
} from "./money";

export const BASE: Currency = "MYR";
export const STATUSES = ["pending", "approved", "paid", "rejected"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  pending: "Pending",
  approved: "Approved",
  paid: "Paid",
  rejected: "Rejected",
};
export const COUNTS_AS_ACTUAL: Status = "paid"; // only a paid invoice is "actual" spend
export type Flag = "over" | "under" | "within";
export const FLAG_LABEL: Record<Flag, string> = {
  over: "Over sanctioned",
  under: "Under sanctioned",
  within: "Within sanctioned",
};
export type Settings = { taxRateBps: number; currencies: Currency[] };
export const DEFAULT_SETTINGS: Settings = { taxRateBps: 800, currencies: ["MYR", "USD", "SGD", "EUR", "JPY", "GBP"] };
// The SAP columns of a CJI3 line that the register keeps but does not calculate with.
export const SAP_FIELDS: [string, string][] = [
  ["wbsElement", "WBS Element"],
  ["costElement", "Cost Element"],
  ["costElementDescr", "Cost element descr."],
  ["name", "Name"],
  ["documentType", "Document Type"],
  ["fiscalYear", "Fiscal Year"],
  ["period", "Period"],
  ["recoveryIndicator", "Recovery Indicator"],
  ["userName", "User Name"],
  ["documentHeaderText", "Document Header Text"],
  ["createdOn", "Created on"],
];

export type Kind = "entry" | "sanctioned";

/** A sanctioned amount, or (with the entry fields) an invoice. Amounts are whole sen. */
export type FinanceRecord = {
  id?: string;
  jdaId: string;
  jdaName: string;
  projectId: string;
  projectCode: string;
  partner: string;
  month: string;
  currency: Currency;
  description: string;
  remarks: string;
  /** Sanctioned amounts: the MVP or deliverable the payment is for (owner, 2026-11-23). */
  mvp?: string;
  legacyId?: string;
  netMinor: Minor | null;
  rate: string | null;
  rateDate: string;
  rateSource: string;
  rateOverridden: boolean;
  taxRateBps: number | null;
  netMyrMinor: Minor;
  taxMyrMinor: Minor;
  grossMyrMinor: Minor;
  /** Invoices: the amount with tax in the invoice's own currency. In MYR only once CJI3 pays it (owner,
   *  2026-12-08: "all currency should be in their original form, the change to MYR is only done post CJI3"). */
  grossMinor?: Minor;
  deletedAt?: string | null;
  // invoices only
  vendor?: string;
  invoiceNo?: string;
  documentDate?: string;
  postingDate?: string;
  dueDate?: string;
  status?: Status;
  fileUrl?: string;
  fileName?: string;
  driveFileId?: string;
  sap?: Record<string, string>;
  missing?: string[];
  [extra: string]: unknown;
};
/** What was typed or imported: text, mostly. */
export type RecordInput = { sap?: Record<string, unknown>; draft?: boolean; [field: string]: unknown };

const str = (v: unknown): string => (v == null ? "" : String(v).trim());
export function isDate(s: unknown): boolean {
  // a real calendar date, written YYYY-MM-DD
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
// An invoice's amount with tax as it stands: in its own currency (grossMinor), or for an older invoice stored
// with a rate, its taxed MYR (owner, 2026-12-08: amounts stay in their original currency until CJI3 pays them).
export const totalOf = (i: Pick<FinanceRecord, "currency" | "grossMinor" | "grossMyrMinor">) =>
  typeof i.grossMinor === "number"
    ? { minor: i.grossMinor, currency: i.currency }
    : { minor: i.grossMyrMinor, currency: BASE as Currency };
// What an invoice counts for in MYR: what CJI3 paid, once paid; before that its taxed MYR, which a
// foreign-currency invoice does not have yet (0: it counts in MYR from the day it is paid).
export const myrOf = (i: Pick<FinanceRecord, "status" | "grossMyrMinor"> & { paidMinor?: unknown }): Minor =>
  i.status === "paid" && typeof i.paidMinor === "number" ? i.paidMinor : i.grossMyrMinor || 0;
export const isMonth = (s: unknown): s is string => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const live = (r: { deletedAt?: string | null }): boolean => !r.deletedAt;
export const partnerKey = (p: unknown): string => str(p).toUpperCase();
// What must be unique among invoices: JDA + invoice number + project. One invoice may bill several
// projects of a JDA, so the project is part of it. The partner (vendor) is deliberately NOT part of it:
// this assumes two vendors never issue the same invoice number for one project (reviews: JDAM-06).
// What makes a duplicate: JDA + invoice number + project. The number is compared ignoring capitals and
// spaces, as the Microsoft List and CJI3 matching compare it (owner, 2026-11-20): "INV-CA 2601" and
// "INV-CA2601" are the same invoice. Hyphens, dots and slashes still count (owner: "don't ignore").
export const invoiceKey = (e: Pick<FinanceRecord, "jdaId" | "projectId"> & { invoiceNo?: string }): string =>
  [e.jdaId, str(e.invoiceNo).toUpperCase().replace(/\s+/g, ""), e.projectId].join("|");

// The table's three amounts: original currency -> MYR -> taxed MYR. Tax is charged on the MYR amount.
export function amounts({
  currency,
  netMinor,
  rate,
  taxRateBps,
}: {
  currency: Currency;
  netMinor: Minor;
  rate: string;
  taxRateBps: number;
}): { netMyrMinor: Minor; taxMyrMinor: Minor; grossMyrMinor: Minor } {
  const netMyrMinor = currency === BASE ? netMinor : convert(netMinor, currency, rate, BASE);
  const taxMyrMinor = percentage(netMyrMinor, taxRateBps);
  return { netMyrMinor, taxMyrMinor, grossMyrMinor: netMyrMinor + taxMyrMinor };
}

// A spreadsheet row that already states its MYR figures (before tax, taxed, or both): kept exactly as written.
function statedAmounts(r: FinanceRecord, input: RecordInput) {
  const bps = r.taxRateBps ?? 0;
  const netMyrMinor =
    r.currency === BASE
      ? (r.netMinor as Minor)
      : str(input.netMyr)
        ? (toMinor(input.netMyr) as Minor)
        : beforeTax(toMinor(input.grossMyr) as Minor, bps);
  const grossMyrMinor = str(input.grossMyr)
    ? (toMinor(input.grossMyr) as Minor)
    : netMyrMinor + percentage(netMyrMinor, bps);
  return { netMyrMinor, taxMyrMinor: grossMyrMinor - netMyrMinor, grossMyrMinor };
}

// One record, an invoice ('entry') or a sanctioned amount ('sanctioned'), from what was typed.
// `prev` is the stored record when editing: fields that were not sent keep their value, and the
// stored MYR amounts are only worked out again when the amount, currency, rate or tax rate changed.
// `input.draft` keeps a record with gaps instead of refusing it: what is missing is listed on the
// record and it stays Pending until someone completes it.
export function build(
  kind: Kind,
  input: RecordInput,
  prev: FinanceRecord | null | undefined,
  settings: Pick<Settings, "taxRateBps">,
): { record: FinanceRecord; errors: string[] } {
  const errors: string[] = [];
  const entry = kind === "entry";
  const pick = (k: string) => str(input[k] !== undefined ? input[k] : prev?.[k]);
  const need = (ok: unknown, message: string): boolean => {
    if (!ok) errors.push(message);
    return !!ok;
  };
  const r = {
    jdaId: pick("jdaId"),
    jdaName: pick("jdaName"),
    projectId: pick("projectId"),
    projectCode: pick("projectCode"),
    partner: pick("partner"),
    month: pick("month"),
    currency: pick("currency").toUpperCase(),
    description: pick("description"),
    remarks: pick("remarks"),
  } as FinanceRecord;
  if (kind === "sanctioned") r.mvp = pick("mvp");
  if (pick("legacyId")) r.legacyId = pick("legacyId"); // the id it had in the old system, so it is never brought over twice
  need(r.jdaId, "Please select a JDA");
  need(r.projectId && r.projectCode, "Please select a project");
  need(r.partner, "Partner is required");
  need(/^[A-Z]{3}$/.test(r.currency), "Currency must be a 3-letter code such as MYR or USD");

  if (entry) {
    Object.assign(r, {
      vendor: pick("vendor") || r.partner,
      invoiceNo: pick("invoiceNo"),
      documentDate: pick("documentDate"),
      postingDate: pick("postingDate"),
      dueDate: pick("dueDate"),
      status: pick("status") || "pending",
      fileUrl: pick("fileUrl"),
      fileName: pick("fileName"),
      driveFileId: pick("driveFileId"),
      sap: Object.fromEntries(
        SAP_FIELDS.map(([k]) => [k, str(input.sap?.[k] !== undefined ? input.sap[k] : prev?.sap?.[k])]).filter(
          ([, v]) => v,
        ),
      ),
    });
    if (!r.month && isDate(r.documentDate)) r.month = (r.documentDate as string).slice(0, 7); // the invoice's own month
    need(r.invoiceNo, "Invoice number is required");
    need(isDate(r.documentDate), "Invoice date must be a valid date");
    for (const [k, label] of [
      ["postingDate", "Posting date"],
      ["dueDate", "Due date"],
    ])
      need(!r[k] || isDate(r[k]), `${label} must be a valid date`);
    need(
      STATUSES.includes(r.status as Status),
      `Status must be one of: ${STATUSES.map((s) => STATUS_LABEL[s]).join(", ")}`,
    );
    need(!r.fileUrl || /^https?:\/\//i.test(r.fileUrl), "File link must start with http:// or https://");
  }
  need(isMonth(r.month), `${entry ? "Payment month" : "Month"} is required, as YYYY-MM`);

  r.netMinor = input.amount !== undefined ? toMinor(input.amount, r.currency) : (prev?.netMinor ?? null);
  // a plain positive number too large to keep exact is "too large", not "not a positive number" (review, 2026-12-09)
  const tooLarge = input.amount !== undefined && r.netMinor === null && /^[\d,\s]+(\.\d*)?$/.test(str(input.amount));
  const amountOk = need((r.netMinor ?? 0) > 0, tooLarge ? "Amount is too large" : "Amount must be a positive number");
  r.taxRateBps = input.taxRate !== undefined ? toBps(input.taxRate) : (prev?.taxRateBps ?? settings.taxRateBps);
  const taxOk = need(r.taxRateBps !== null, "Tax rate must be a percentage between 0 and 100");

  const stated = str(input.grossMyr) !== "" || (str(input.netMyr) !== "" && r.currency !== BASE);
  const statedOk =
    !stated ||
    need(
      ["grossMyr", "netMyr"].every((k) => !str(input[k]) || (toMinor(input[k]) ?? 0) > 0),
      "The MYR amounts in the file must be positive numbers",
    );
  let rateOk = true;
  if (r.currency === BASE) Object.assign(r, { rate: "1", rateDate: "", rateSource: "base", rateOverridden: false });
  else {
    Object.assign(r, {
      rate: input.rate !== undefined ? normRate(input.rate) : (prev?.rate ?? null),
      rateDate: pick("rateDate"),
      rateSource: pick("rateSource") || "manual",
      rateOverridden: (input.rateOverridden !== undefined ? input.rateOverridden : prev?.rateOverridden) === true,
    });
    if (!r.rate && stated && amountOk && taxOk && !errors.length) {
      // both amounts given, no rate: record the rate they imply
      Object.assign(r, {
        rate: impliedRate(r.netMinor as Minor, r.currency, statedAmounts(r, input).netMyrMinor),
        rateSource: "worked out from the imported amounts",
      });
    }
    // an invoice needs no rate: it stays in its own currency, and its MYR is what CJI3 paid (owner, 2026-12-08)
    rateOk = entry && !r.rate && !stated ? true : need(r.rate, `Rate to ${BASE} must be a positive number`);
    need(!r.rateDate || isDate(r.rateDate), "Rate date must be a valid date");
  }

  const unchanged = prev && (["netMinor", "currency", "rate", "taxRateBps"] as const).every((k) => prev[k] === r[k]);
  const noMyrYet = entry && r.currency !== BASE && !r.rate && !stated;
  if (amountOk && taxOk && rateOk && statedOk && noMyrYet)
    Object.assign(r, { rate: null, netMyrMinor: 0, taxMyrMinor: 0, grossMyrMinor: 0 });
  else if (amountOk && taxOk && rateOk && statedOk) {
    if (stated) {
      const a = statedAmounts(r, input);
      if (need(a.taxMyrMinor >= 0, "The taxed MYR amount in the file is smaller than the amount before tax"))
        Object.assign(r, a);
    } else
      Object.assign(
        r,
        unchanged
          ? { netMyrMinor: prev.netMyrMinor, taxMyrMinor: prev.taxMyrMinor, grossMyrMinor: prev.grossMyrMinor }
          : amounts({
              currency: r.currency,
              netMinor: r.netMinor as Minor,
              rate: r.rate as string,
              taxRateBps: r.taxRateBps as number,
            }),
      );
  }
  if (r.grossMyrMinor === undefined) Object.assign(r, { netMyrMinor: 0, taxMyrMinor: 0, grossMyrMinor: 0 });
  // an invoice's amount with tax in its own currency: as stated (the List's "with tax", kept to the cent), else
  // worked out; for MYR it is the taxed MYR
  if (entry && amountOk && taxOk) {
    const stated = str(input.gross) ? toMinor(input.gross, r.currency) : null;
    const same =
      prev && prev.netMinor === r.netMinor && prev.taxRateBps === r.taxRateBps && prev.currency === r.currency;
    r.grossMinor =
      r.currency === BASE && r.grossMyrMinor
        ? r.grossMyrMinor
        : stated != null && stated >= (r.netMinor as Minor)
          ? stated
          : same && typeof prev.grossMinor === "number"
            ? prev.grossMinor
            : (r.netMinor as Minor) + percentage(r.netMinor as Minor, r.taxRateBps as number);
  }
  // Limits, so that nothing typed, pasted or imported can outgrow a column or a number: text fields
  // hold 200 characters (description and remarks 1,000, partner 40), and amounts stay exact.
  // These hold for every record, a draft included: a draft's gaps are listed on it, but it is never
  // stored with an amount too large to be exact, and its text is cut to the limit rather than kept long.
  const always: string[] = [];
  if (!(Number.isSafeInteger(r.grossMyrMinor) && r.grossMyrMinor <= 1e15 && (r.netMinor == null || r.netMinor <= 1e15)))
    always.push("Amount is too large");
  const limit = (k: string) => (k === "description" || k === "remarks" ? 1000 : k === "partner" ? 40 : 200);
  const sapFields: [string, string][] = Object.keys(r.sap || {}).map((sk) => [
    "sap." + sk,
    `SAP: ${SAP_FIELDS.find((f) => f[0] === sk)?.[1] ?? sk}`,
  ]);
  for (const [k, label] of [...AUDITED[kind], ...sapFields]) {
    const sap = k.startsWith("sap.");
    const value = sap ? r.sap?.[k.slice(4)] : r[k];
    if (typeof value !== "string" || value.length <= limit(k)) continue;
    if (!input.draft) always.push(`${label} is too long (${limit(k)} characters at most)`);
    else if (sap && r.sap) r.sap[k.slice(4)] = value.slice(0, limit(k));
    else r[k] = value.slice(0, limit(k));
  }

  if (entry) {
    r.missing = input.draft ? errors.splice(0) : [];
    if (r.missing.length && r.status !== "rejected") r.status = "pending";
  }
  errors.push(...always);
  return { record: r, errors };
}

/* ---------- Payment Table: one row per project + partner + month ---------- */
// The partner and the month: IBM-2508 (owner, 2026-11-23: the project codes were stand-ins, "replace the
// code with partners"). `projectCode` is kept as a parameter for the callers, and not used.
export const rowId = (_projectCode: string, partner: string, month: string): string =>
  `${partnerKey(partner).replace(/\s+/g, "")}-${month.slice(2, 4)}${month.slice(5, 7)}`; // IBM-2508
export const rowKey = (r: FinanceRecord) => [r.projectId, partnerKey(r.partner), r.month].join("|");
const sum = <T>(list: T[], field: keyof T): Minor => list.reduce((t, x) => t + ((x[field] as number) || 0), 0);

export type PaymentRow = {
  key: string;
  id: string;
  month: string;
  partner: string;
  projectId: string;
  projectCode: string;
  jdaId: string;
  sanctioned: FinanceRecord[];
  invoices: FinanceRecord[];
  ptMyrMinor: Minor;
  withTaxMinor: Minor;
  actualMinor: Minor;
  varianceMinor: Minor;
  invoicedMinor: Minor;
  flag: Flag;
};

// What an invoice has paid, month by month (the month CJI3 posted each payment: owner, 2026-12-08, "use the month
// the invoice was paid"): a Paid invoice, or an approved one part paid so far. `paidByMonth` is kept by CJI3
// matching; an invoice paid before it was kept counts in the month it was paid (paidMonth), else its own month.
export function paidMonths(e: FinanceRecord): [string, Minor][] {
  const paid = e.status === COUNTS_AS_ACTUAL;
  const part = e.status === "approved" && typeof e.partPaidMinor === "number";
  if (!paid && !part) return [];
  const by = e.paidByMonth as Record<string, number> | null | undefined;
  if (by && typeof by === "object" && Object.keys(by).length)
    return Object.entries(by).filter((m): m is [string, number] => isMonth(m[0]) && typeof m[1] === "number");
  if (paid)
    return [
      [
        isMonth(e.paidMonth) ? (e.paidMonth as string) : e.month,
        typeof e.paidMinor === "number" ? e.paidMinor : e.grossMyrMinor || 0,
      ],
    ];
  return [[e.month, e.partPaidMinor as number]];
}

// Nothing here is stored: a row is a project + partner + month, added up each time from the records under it, so
// an edit anywhere shows at once and every figure can be traced. A row is there when anything happened in it
// (owner, 2026-12-08): something sanctioned for the month, an invoice dated in it (Total invoiced), or a payment
// CJI3 posted in it (Paid, in the month it was paid, not the invoice's).
export function paymentTable(sanctioned: FinanceRecord[], entries: FinanceRecord[]): PaymentRow[] {
  type Open = Pick<
    PaymentRow,
    "key" | "id" | "month" | "partner" | "projectId" | "projectCode" | "jdaId" | "sanctioned" | "invoices"
  > & { invoicedMinor: Minor; actualMinor: Minor };
  const rows = new Map<string, Open>();
  const rowOf = (r: FinanceRecord, month = r.month): Open => {
    const key = [r.projectId, partnerKey(r.partner), month].join("|");
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        id: rowId(r.projectCode, r.partner, month),
        month,
        partner: r.partner,
        projectId: r.projectId,
        projectCode: r.projectCode,
        jdaId: r.jdaId,
        sanctioned: [],
        invoices: [],
        invoicedMinor: 0,
        actualMinor: 0,
      };
      rows.set(key, row);
    }
    return row;
  };
  sanctioned.filter(live).forEach((s) => rowOf(s).sanctioned.push(s));
  for (const e of entries.filter((x) => live(x) && x.status !== "rejected")) {
    if (isMonth(e.month)) {
      const row = rowOf(e);
      row.invoices.push(e);
      row.invoicedMinor += myrOf(e); // a foreign-currency invoice counts once CJI3 has paid it
    }
    for (const [month, minor] of paidMonths(e)) {
      const row = rowOf(e, month);
      if (!row.invoices.includes(e)) row.invoices.push(e);
      row.actualMinor += minor;
    }
  }
  return [...rows.values()]
    .map((r) => {
      const withTaxMinor = sum(r.sanctioned, "grossMyrMinor");
      const varianceMinor = r.actualMinor - withTaxMinor;
      return {
        ...r,
        ptMyrMinor: sum(r.sanctioned, "netMyrMinor"),
        withTaxMinor,
        varianceMinor,
        flag: (varianceMinor > 0 ? "over" : varianceMinor < 0 ? "under" : "within") as Flag,
      };
    })
    .sort(
      (a, b) =>
        a.month.localeCompare(b.month) ||
        a.projectCode.localeCompare(b.projectCode) ||
        a.partner.localeCompare(b.partner),
    );
}
// The summary cells: what was sanctioned, what has been invoiced, what has actually been paid, and what is left.
export function tableTotals(rows: PaymentRow[]) {
  const sanctionedMinor = sum(rows, "withTaxMinor");
  const actualMinor = sum(rows, "actualMinor");
  return {
    sanctionedMinor,
    invoicedMinor: sum(rows, "invoicedMinor"),
    actualMinor,
    remainingMinor: sanctionedMinor - actualMinor,
  };
}

/* ---------- Audit: what an edit changed, in words ---------- */
const AUDITED: Record<Kind, [string, string][]> = {
  entry: [
    ["jdaName", "JDA"],
    ["projectCode", "Project"],
    ["partner", "Partner"],
    ["vendor", "Vendor"],
    ["invoiceNo", "Invoice number"],
    ["documentDate", "Invoice date"],
    ["postingDate", "Posting date"],
    ["dueDate", "Due date"],
    ["month", "Payment month"],
    ["netMinor", "Original amount"],
    ["rate", "Rate to MYR"],
    ["rateDate", "Rate date"],
    ["rateSource", "Rate source"],
    ["rateOverridden", "Rate overridden"],
    ["taxRateBps", "Tax rate"],
    ["netMyrMinor", "MYR amount"],
    ["taxMyrMinor", "Tax (MYR)"],
    ["grossMyrMinor", "Taxed MYR"],
    ["status", "Status"],
    ["description", "Description"],
    ["remarks", "Remarks"],
    ["fileUrl", "File link"],
  ],
  sanctioned: [
    ["jdaName", "JDA"],
    ["projectCode", "Project"],
    ["partner", "Partner"],
    ["month", "Month"],
    ["netMinor", "PT amount (original currency)"],
    ["rate", "Rate to MYR"],
    ["rateDate", "Rate date"],
    ["rateSource", "Rate source"],
    ["rateOverridden", "Rate overridden"],
    ["taxRateBps", "Tax rate"],
    ["netMyrMinor", "PT amount (MYR)"],
    ["taxMyrMinor", "Tax (MYR)"],
    ["grossMyrMinor", "w TAX"],
    ["mvp", "MVP"],
    ["description", "Description"],
    ["remarks", "Remarks"],
  ],
};
export function display(field: string, rec: Partial<FinanceRecord> | null | undefined): string {
  const v = rec?.[field];
  if (v == null || v === "") return "";
  if (field === "netMinor") return money(v as Minor, rec?.currency);
  if (field.endsWith("MyrMinor")) return money(v as Minor, BASE);
  if (field === "taxRateBps") return fromBps(v as number) + "%";
  if (field === "status") return STATUS_LABEL[v as Status] || String(v);
  return typeof v === "boolean" ? (v ? "Yes" : "") : String(v);
}
export type Change = { field: string; old: string; new: string };
export function changes(
  kind: Kind,
  prev: Partial<FinanceRecord> | null | undefined,
  next: Partial<FinanceRecord> | null | undefined,
): Change[] {
  const out: Change[] = [];
  for (const [k, field] of AUDITED[kind]) {
    const a = display(k, prev);
    const b = display(k, next);
    if (a !== b) out.push({ field, old: a, new: b });
  }
  if (kind === "entry")
    for (const [k, label] of SAP_FIELDS) {
      const a = str(prev?.sap?.[k]);
      const b = str(next?.sap?.[k]);
      if (a !== b) out.push({ field: `SAP: ${label}`, old: a, new: b });
    }
  return out;
}
// How a record is named in the audit log and in messages.
export const refOf = (kind: Kind, r: Partial<FinanceRecord>): string =>
  kind === "entry"
    ? `Invoice ${r.invoiceNo || "(no number)"}`
    : `Sanctioned ${isMonth(r.month) ? rowId(r.projectCode ?? "", r.partner ?? "", r.month) : r.projectCode}`;

/* ---------- A sanctioned amount that covers several months ---------- */
export const MAX_SPAN = 60;
// 2026-01 .. 2026-03 -> ['2026-01', '2026-02', '2026-03']; empty unless both are months, in order, and at most MAX_SPAN
// months in all (the previous system let 61 through: reviews LOG-24).
export function monthsBetween(from: string, to: string): string[] {
  if (!isMonth(from) || !isMonth(to) || to < from) return [];
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5));
  while (out.length < MAX_SPAN) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    out.push(month);
    if (month === to) return out;
    if (m === 12) {
      y++;
      m = 1;
    } else m++;
  }
  return [];
}
// The Payment Table works month by month, so an amount sanctioned for a run of months becomes one
// record per month. Either the amount is what each month gets, or (`split`) it is the total, shared out
// evenly in whole sen: any sen left over go one each to the earliest months, so the months add up to
// exactly the total.
export function spreadOverMonths<T extends RecordInput & { month: string; amount?: unknown; currency?: unknown }>(
  input: T,
  toMonth: string,
  split: boolean,
): T[] {
  const months = monthsBetween(input.month, toMonth);
  const n = months.length;
  const total = toMinor(input.amount, String(input.currency || "").toUpperCase());
  if (n < 2) return [input];
  const share = (i: number) =>
    split && total !== null && total > 0
      ? fmt(Math.floor(total / n) + (i < total % n ? 1 : 0), String(input.currency), true)
      : input.amount;
  return months.map((month, i) => ({
    ...input,
    month,
    amount: share(i),
    description: `${str(input.description)} (month ${i + 1} of ${n}, ${months[0]} to ${months[n - 1]})`.trim(),
  }));
}
