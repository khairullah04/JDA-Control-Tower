// Spreadsheets in and out: CSV text, reading a table out of a sheet, dates, and the column layouts of the
// CJI3 sheet and the Payment Table. Pure functions, shared by the browser and the server.
// Ported from the previous system (web/control-tower/invoices/js/finance/sheets.js). Left behind: the
// old tracker's one-off migration (legacyEntryInput, legacySanctionedInput) and the Google Drive AI
// import (extractedInputs, knownPartner); AI extraction comes back through an adapter later.
import { fmt, fromBps } from "./money";
import {
  BASE,
  FLAG_LABEL,
  SAP_FIELDS,
  STATUSES,
  STATUS_LABEL,
  type FinanceRecord,
  type PaymentRow,
  type RecordInput,
  type Status,
} from "./core";
import type { Currency, Minor } from "./money";

/** A cell of a sheet as read from a file. */
export type Cell = string | number | boolean | null | undefined;
/** A cell to write: text, or { n } for a number (a spreadsheet gets a number, CSV gets plain digits). */
export type OutCell = string | number | { n: string } | null | undefined;
export type Sheet = { name?: string; rows: Cell[][] };
/** A row of a table read by tableIn: headings (letters and digits only) to text, and its line number. */
export type TableRow = { _line: number; [heading: string]: string | number };

/* ---------- CSV ---------- */
const num = (minor: Minor | null | undefined, currency?: Currency): OutCell =>
  minor == null ? "" : { n: fmt(minor, currency, true) };
const text = (c: unknown): string => (c == null ? "" : String(c));
const safe = (s: string) => (/^[=+@]|^-(?!\d)/.test(s) ? `'${s}` : s); // never let a cell be read as a formula
export const toCsv = (matrix: OutCell[][]): string =>
  matrix
    .map((row) =>
      row
        .map((c) => {
          const s = c && typeof c === "object" ? c.n : safe(text(c));
          return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\r\n");

/* ---------- Markdown ---------- */
// The weekly files (owner, 2026-11-18: "uploaded weekly by markdown format"): every table in a Markdown
// file becomes a sheet, named by the heading above it, so the same rules read them as an export or a CSV.
// A table is a header row, a line of dashes (| --- | :--: |), then its rows. The pipes at the ends are
// optional; "\|" is a pipe inside a cell; a pipe inside `code` does not split the cell either.
const SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let code = false;
  const body = line.trim().replace(/^\|/, "");
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\" && body[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (ch === "`") {
      code = !code;
      cell += ch;
    } else if (ch === "|" && !code) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  if (cell.trim() || !/\|\s*$/.test(line)) cells.push(cell);
  return cells.map(markdownCell);
}
// A cell's words: line breaks (<br>) kept as new lines, bold/italic/code marks dropped, links kept as
// [label](url) one per line (that is how supporting documents are read), "&nbsp;" and "&amp;" as text.
function markdownCell(raw: string): string {
  return raw
    .trim()
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\)\s*[,;]?\s*(?=\[[^\]]*\]\()/g, ")\n")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=$|[\s).,;:])/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}
export function parseMarkdownTables(input: string): Sheet[] {
  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);
  const sheets: Sheet[] = [];
  let heading = "";
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const h = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (h) {
      heading = h[1];
      continue;
    }
    if (!line.includes("|") || !SEPARATOR.test((lines[i + 1] ?? "").trim())) continue;
    const rows: string[][] = [splitRow(line)];
    i += 2;
    while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
    i--;
    const n = sheets.length + 1;
    sheets.push({
      name: heading ? (sheets.some((s) => s.name === heading) ? `${heading} (${n})` : heading) : `Table ${n}`,
      rows,
    });
  }
  return sheets;
}

export function parseCsv(input: string): string[][] {
  const rows: string[][] = [[]];
  const last = () => rows[rows.length - 1];
  let field = "";
  let quoted = false;
  const csv = input.replace(/^﻿/, "");
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (csv[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      last().push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && csv[i + 1] === "\n") i++;
      last().push(field);
      field = "";
      rows.push([]);
    } else field += ch;
  }
  last().push(field);
  return rows;
}

/* ---------- Reading a sheet ---------- */
export const norm = (h: unknown): string =>
  text(h)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
// The rows under the first header row that carries one of `headers`, down to the next blank row (or, with
// `throughBlankRows`, to the end of the sheet, blank rows skipped: a CJI3 export must not lose the lines
// under a stray blank row, reviews LOG-07). Each row is keyed by its column heading with everything but
// letters and digits removed.
const ends = new WeakMap<TableRow[], { blankLine: number; after: number }>();
export function tableIn(sheets: Sheet[], headers: string[], { throughBlankRows = false } = {}): TableRow[] | null {
  for (const { rows } of sheets) {
    const at = rows.findIndex((r) => r.some((c) => headers.includes(norm(c))));
    if (at < 0) continue;
    const head = rows[at].map(norm);
    const out: TableRow[] = [];
    const filled = (r: Cell[]) => r.some((c) => text(c).trim());
    let i = at + 1;
    for (; i < rows.length && (throughBlankRows || filled(rows[i])); i++) {
      if (!filled(rows[i])) continue;
      out.push({
        _line: i + 1,
        ...Object.fromEntries(head.map((h, j) => [h, text(rows[i][j]).trim()]).filter(([h]) => h)),
      });
    }
    const after = rows.slice(i).filter(filled).length;
    ends.set(out, { blankLine: after ? i + 1 : 0, after });
    return out;
  }
  return null;
}
// Where a table read by tableIn stopped: the blank line that ended it, and how many lines with something
// in them lie below and were not read. { blankLine: 0, after: 0 } when nothing was left out.
export const tableEnd = (rows: TableRow[]) => ends.get(rows) || { blankLine: 0, after: 0 };
// The first of `names` the row has a value for. A name ending in * matches any heading that starts with it.
const val = (row: TableRow, ...names: string[]): string => {
  for (const n of names) {
    const key = n.endsWith("*") ? Object.keys(row).find((h) => h.startsWith(n.slice(0, -1)) && row[h]) : n;
    if (key && row[key]) return String(row[key]);
  }
  return "";
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
export type DateOrder = "mdy" | "dmy";
// 2025-10-27, 10/27/2025, 27/10/2025, 27.10.2025 -> 2025-10-27. `order` settles the ones that could be either.
export function toIsoDate(value: unknown, order: DateOrder = "mdy"): string {
  const v = text(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const m = v.match(DMY);
  if (!m) return v; // left as written: validation will say it is not a date
  const a = Number(m[1]);
  const b = Number(m[2]);
  const [month, day] = a > 12 ? [b, a] : b > 12 ? [a, b] : order === "dmy" ? [b, a] : [a, b];
  return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
// How a file writes its dates. One whose dates include a first number above 12 is written day first;
// otherwise month first, as in the CJI3 sheet. `sure` is false when every date could be read either way
// (03/04/2026), so month first is only a guess and the person importing has to say.
export function dateOrder(values: unknown[]): { order: DateOrder; sure: boolean } {
  const dates = values.map((v) => text(v).trim().match(DMY)).filter((m): m is RegExpMatchArray => !!m);
  const dayFirst = dates.some((m) => Number(m[1]) > 12);
  const monthFirst = dates.some((m) => Number(m[2]) > 12);
  return { order: dayFirst ? "dmy" : "mdy", sure: !dates.length || dayFirst || monthFirst };
}
// 2025-08, 2025-08-14, Aug-25, August 2025, 08/2025 -> 2025-08
export function toMonth(value: unknown): string {
  const v = text(value).trim();
  if (/^\d{4}-\d{2}/.test(v)) return v.slice(0, 7);
  const named = v.match(/^([A-Za-z]{3})[A-Za-z]*[\s/-]+(\d{2}|\d{4})$/);
  const at = named ? MONTHS.indexOf(named[1].toLowerCase()) : -1;
  if (named && at >= 0)
    return `${named[2].length === 2 ? "20" + named[2] : named[2]}-${String(at + 1).padStart(2, "0")}`;
  const numbered = v.match(/^(\d{1,2})[/-](\d{4})$/);
  return numbered ? `${numbered[2]}-${numbered[1].padStart(2, "0")}` : v;
}

/* ---------- Import: sheet rows -> inputs for the register ---------- */
export const ENTRY_HEADERS = ["referenceinvoicename", "reference", "valuetrancurr", "invoicenumber"];
export const SANCTIONED_HEADERS = ["monthpt", "ptamountmyr", "ptamountoriginalcurrency"];
export type ProjectRef = { id: string; name: string };
export type JdaRef = { id: string; name: string };
export type ImportRow = { line: number; error: string; input: RecordInput };
const projectOf = (projects: ProjectRef[], code: string) =>
  projects.find((p) => norm(p.name) === norm(code) && norm(code));

// How the dates of a CJI3 sheet are written, judged from all its date columns together.
export const entryDateOrder = (rows: TableRow[]) =>
  dateOrder(
    rows.flatMap((r) => [
      val(r, "documentdate", "invoicedate"),
      val(r, "postingdate"),
      val(r, "duedate"),
      val(r, "ratedate"),
    ]),
  );

// CJI3-sheet rows as invoices. `status` is given to rows that do not state one. `order` is how its dates
// are written, when the person importing has said; otherwise it is judged from the file.
export function entryInputs(
  rows: TableRow[],
  {
    jda,
    projects,
    status,
    order = entryDateOrder(rows).order,
  }: { jda: JdaRef; projects: ProjectRef[]; status?: Status; order?: DateOrder },
): ImportRow[] {
  return rows
    .filter((r) => val(r, "referenceinvoicename", "reference", "invoicenumber", "invoice", "valuetrancurr", "amount"))
    .map((r) => {
      const named = val(r, "name").match(/-\s*([^()]+?)\s*\(([^()]+)\)\s*$/); // "TriCipta AI - <project>(<partner>)"
      const code = val(r, "coobjectname", "project") || named?.[1] || "";
      const project = projectOf(projects, code);
      const stated = val(r, "status").toLowerCase();
      return {
        line: r._line,
        error: project ? "" : `No project "${code}" in ${jda.name}`,
        input: {
          jdaId: jda.id,
          jdaName: jda.name,
          projectId: project?.id,
          projectCode: project?.name,
          partner: val(r, "partner") || named?.[2] || "",
          vendor: val(r, "vendor"),
          invoiceNo: val(r, "referenceinvoicename", "reference", "invoicenumber", "invoice"),
          documentDate: toIsoDate(val(r, "documentdate", "invoicedate"), order),
          postingDate: toIsoDate(val(r, "postingdate"), order),
          dueDate: toIsoDate(val(r, "duedate"), order),
          month: toMonth(val(r, "paymentmonth", "monthpt", "month")),
          currency: val(r, "transactioncurrency", "currency") || BASE,
          amount: val(r, "valuetrancurr", "originalamount", "amount"),
          rate: val(r, "forex", "ratetomyr", "rate") || undefined,
          rateDate: toIsoDate(val(r, "ratedate"), order),
          rateSource: val(r, "ratesource") || "imported",
          netMyr: val(r, "valueinobjcrcy", "myrbeforetax"),
          grossMyr: val(r, "valcoareacrcy*", "taxedmyr"),
          taxRate: val(r, "taxrate*").replace("%", "") || undefined,
          status: STATUSES.find((s) => s === stated || STATUS_LABEL[s].toLowerCase() === stated) || status,
          description: val(r, "description", "documentheadertext"),
          remarks: val(r, "remarks"),
          fileUrl: val(r, "filelink"),
          sap: Object.fromEntries(SAP_FIELDS.map(([k, label]) => [k, val(r, norm(label))])),
          source: "import",
        },
      };
    });
}

// Payment Table rows: their sanctioned side only. A line that only lists a further invoice of the row above is skipped.
export function sanctionedInputs(
  rows: TableRow[],
  { jda, projects }: { jda: JdaRef; projects: ProjectRef[] },
): ImportRow[] {
  return rows
    .filter((r) => val(r, "monthpt", "month") && val(r, "ptamountoriginalcurrency", "ptamountmyr", "amount"))
    .map((r) => {
      const code = val(r, "project");
      const project = projectOf(projects, code);
      const original = val(r, "ptamountoriginalcurrency");
      const currency = (original && val(r, "ptcurrency", "currency").toUpperCase()) || BASE;
      const foreign = currency !== BASE;
      return {
        line: r._line,
        error: project ? "" : `No project "${code}" in ${jda.name}`,
        input: {
          jdaId: jda.id,
          jdaName: jda.name,
          projectId: project?.id,
          projectCode: project?.name,
          partner: val(r, "partner"),
          month: toMonth(val(r, "monthpt", "month")),
          currency,
          amount: foreign ? original : val(r, "ptamountmyr", "amount") || original,
          netMyr: foreign ? val(r, "ptamountmyr") : "",
          grossMyr: val(r, "wtax"),
          rate: val(r, "forex", "ratetomyr", "rate") || undefined,
          rateSource: "imported",
          taxRate: val(r, "taxrate*").replace("%", "") || undefined,
          description: val(r, "description"),
          remarks: val(r, "remarks"),
          source: "import",
        },
      };
    });
}

/* ---------- Export ---------- */
export const ENTRY_COLUMNS = [
  "JDA",
  "WBS Element",
  "CO Object Name",
  "Cost Element",
  "Cost element descr.",
  "Name",
  "Object Currency",
  "Value in Obj. Crcy",
  "Document Type",
  "Fiscal Year",
  "Period",
  "Posting Date",
  "Document Date",
  "Recovery Indicator",
  "User Name",
  "Transaction Currency",
  "Value TranCurr",
  "Document Header Text",
  "Val/COArea Crcy(after tax in ringgit)",
  "Created on",
  "Reference(invoice name)",
  "Remarks",
  "Forex",
  "Partner",
  "Vendor",
  "Payment Month",
  "Status",
  "Tax rate %",
  "Rate date",
  "Rate source",
  "Due date",
  "Description",
  "File link",
];
// The CJI3 sheet's own columns, in its order, then the register's extra ones. It imports back as it is.
export const entrySheet = (entries: FinanceRecord[]): OutCell[][] => [
  ENTRY_COLUMNS,
  ...entries.map((e): OutCell[] => {
    const s = e.sap || {};
    return [
      e.jdaName,
      s.wbsElement,
      e.projectCode,
      s.costElement,
      s.costElementDescr,
      s.name,
      BASE,
      num(e.netMyrMinor),
      s.documentType,
      s.fiscalYear,
      s.period,
      e.postingDate,
      e.documentDate,
      s.recoveryIndicator,
      s.userName,
      e.currency,
      num(e.netMinor, e.currency),
      s.documentHeaderText,
      num(e.grossMyrMinor),
      s.createdOn,
      e.invoiceNo,
      e.remarks,
      e.currency === BASE || !e.rate ? "" : { n: e.rate },
      e.partner,
      e.vendor,
      e.month,
      e.status ? STATUS_LABEL[e.status] : "",
      { n: fromBps(e.taxRateBps ?? 0) },
      e.rateDate,
      e.rateSource,
      e.dueDate,
      e.description,
      e.fileUrl,
    ];
  }),
];

export const PAYMENT_COLUMNS = [
  "ID",
  "Month (PT)",
  "Partner",
  "Project",
  "PT Amount (Original Currency)",
  "PT Amount (MYR)",
  "w TAX",
  "Invoice",
  "CJI3 (Original Currency)",
  "CJI3 (MYR)",
  "CJI3 w TAX",
  "Total",
  "Variance",
  "Status",
  "Remarks",
  "PT Currency",
  "CJI3 Currency",
  "Invoice status",
  // added 2026-11-23 with the new Payment table page (the owner's sheet)
  "Total Amt Invoiced",
  "Remaining",
  "MVP",
];
// The original-currency figure of a row's sanctioned amounts, when they are all in one currency.
export function ptOriginal(row: Pick<PaymentRow, "sanctioned">): { currency: Currency; minor: Minor } | null {
  const currencies = [...new Set(row.sanctioned.map((s) => s.currency))];
  return currencies.length === 1
    ? { currency: currencies[0], minor: row.sanctioned.reduce((t, s) => t + (s.netMinor ?? 0), 0) }
    : null;
}
export const rowRemarks = (row: Pick<PaymentRow, "sanctioned">): string =>
  row.sanctioned
    .map((s) => s.remarks)
    .filter(Boolean)
    .join("; ");
// One line per invoice; the row's own figures sit on its first line.
export function paymentSheet(rows: (PaymentRow & { mvp?: string })[]): OutCell[][] {
  const out: OutCell[][] = [PAYMENT_COLUMNS];
  for (const r of rows) {
    const pt = ptOriginal(r);
    const has = r.sanctioned.length > 0;
    (r.invoices.length ? r.invoices : [null]).forEach((i, n) =>
      out.push([
        ...(n
          ? ["", "", "", "", "", "", ""]
          : [
              r.id,
              r.month,
              r.partner,
              r.projectCode,
              pt ? num(pt.minor, pt.currency) : "",
              has ? num(r.ptMyrMinor) : "",
              has ? num(r.withTaxMinor) : "",
            ]),
        i?.invoiceNo ?? "",
        i ? num(i.netMinor, i.currency) : "",
        i ? num(i.netMyrMinor) : "",
        i ? num(i.grossMyrMinor) : "",
        ...(n
          ? ["", "", "", "", ""]
          : [num(r.actualMinor), num(r.varianceMinor), FLAG_LABEL[r.flag], rowRemarks(r), pt?.currency ?? ""]),
        i?.currency ?? "",
        i?.status ? STATUS_LABEL[i.status] : "",
        ...(n ? ["", "", ""] : [num(r.invoicedMinor), num((has ? r.withTaxMinor : 0) - r.actualMinor), r.mvp ?? ""]),
      ]),
    );
  }
  return out;
}
