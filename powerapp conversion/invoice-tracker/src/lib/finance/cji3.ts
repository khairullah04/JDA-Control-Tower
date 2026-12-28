// CJI3 lines: the company's payment evidence, exported from SAP and uploaded again and again as payments
// are made one at a time. It comes as two files: one for JDA 3, one for JDA 1 and JDA 2 together. This
// reads such a file and decides, line by line, what an upload does: add a line not seen before, skip one
// already in, or update one already in whose other columns have changed. Pure functions; nothing is
// written here. Ported unchanged from the previous system (web/control-tower/invoices/js/finance/cji3.js).
import { fmt, toMinor, type Currency, type Minor } from "./money";
import { dateOrder, tableIn, toIsoDate, type DateOrder, type Sheet, type TableRow } from "./sheets";
import type { Change } from "./core";

// The file's 22 columns: how each is stored, and the heading it is read from (letters and digits only; a
// trailing * matches any heading that starts with it, e.g. "Forex Confidential - For PETRONAS Staff Only…").
export const COLUMNS: [string, string, string][] = [
  ["wbs", "WBS Element", "wbselement"],
  ["coObject", "CO Object Name", "coobjectname"],
  ["costElement", "Cost Element", "costelement"],
  ["costElementDescr", "Cost element descr.", "costelementdescr"],
  ["name", "Name", "name"],
  ["objectCurrency", "Object Currency", "objectcurrency"],
  ["valueObj", "Value in Obj. Crcy", "valueinobjcrcy"],
  ["documentType", "Document Type", "documenttype"],
  ["fiscalYear", "Fiscal Year", "fiscalyear"],
  ["period", "Period", "period"],
  ["postingDate", "Posting Date", "postingdate"],
  ["documentDate", "Document Date", "documentdate"],
  ["recoveryIndicator", "Recovery Indicator", "recoveryindicator"],
  ["userName", "User Name", "username"],
  ["currency", "Transaction Currency", "transactioncurrency"],
  ["valueTran", "Value TranCurr", "valuetrancurr"],
  ["headerText", "Document Header Text", "documentheadertext"],
  ["valueCoArea", "Val/COArea Crcy", "valcoareacrcy*"],
  ["createdOn", "Created on", "createdon"],
  ["reference", "Reference", "reference*"],
  ["remarks", "Remarks", "remarks"],
  ["forex", "Forex", "forex*"],
];
// What makes a line the same line again (agreed with the owner, 2026-10-19). The file has no SAP document
// or line number, so a line is known by these; two lines identical in all of them are told apart by their
// order in the file (the 1st, the 2nd…).
export const KEY_FIELDS = [
  "wbs",
  "reference",
  "postingDate",
  "documentDate",
  "documentType",
  "costElement",
  "currency",
  "valueTranMinor",
];
// The columns a file must have: the key's, so that lines can be told apart at all.
export const REQUIRED = [
  "wbs",
  "reference",
  "postingDate",
  "documentDate",
  "documentType",
  "costElement",
  "currency",
  "valueTran",
];
// The other columns: when one of these differs on a line already in, the line is updated (and logged).
export const UPDATABLE = COLUMNS.map(([k]) => k)
  .filter((k) => !REQUIRED.includes(k))
  .concat(["valueObjMinor", "valueCoAreaMinor"])
  .filter((k) => !["valueObj", "valueCoArea"].includes(k));
export const LABEL: Record<string, string> = Object.fromEntries([
  ...COLUMNS.map(([k, label]) => [k, label]),
  ["valueTranMinor", "Value TranCurr"],
  ["valueObjMinor", "Value in Obj. Crcy"],
  ["valueCoAreaMinor", "Val/COArea Crcy"],
]);

// The two files, and the JDAs each one is about (by name, as the register names its JDAs).
export type GroupId = "jda12" | "jda3";
export const GROUPS: Record<GroupId, { label: string; jdas: string[] }> = {
  jda12: { label: "JDA 1 + JDA 2", jdas: ["jda1", "jda2"] },
  jda3: { label: "JDA 3", jdas: ["jda3"] },
};
export const jdaKey = (name: unknown): string =>
  String(name || "")
    .toLowerCase()
    .replace(/\s+/g, "");
export const inGroup = (group: string, jdaName: unknown): boolean =>
  !!GROUPS[group as GroupId]?.jdas.includes(jdaKey(jdaName));

/** One line of a CJI3 file, as read. Amounts are whole minor units (null when the cell is empty). */
export type Cji3Line = {
  wbs: string;
  coObject: string;
  costElement: string;
  costElementDescr: string;
  name: string;
  objectCurrency: string;
  documentType: string;
  fiscalYear: string;
  period: string;
  postingDate: string;
  documentDate: string;
  recoveryIndicator: string;
  userName: string;
  currency: Currency;
  headerText: string;
  createdOn: string;
  reference: string;
  remarks: string;
  forex: string;
  valueTranMinor: Minor | null;
  valueObjMinor: Minor | null;
  valueCoAreaMinor: Minor | null;
  line: number;
  key: string;
  occurrence: number;
  lineKey: string;
  [extra: string]: unknown;
};

const text = (v: unknown): string => (v == null ? "" : String(v).trim());
const cell = (row: TableRow, header: string): string => {
  if (!header.endsWith("*")) return text(row[header]);
  const h = Object.keys(row).find((k) => k.startsWith(header.slice(0, -1)));
  return h ? text(row[h]) : "";
};
// SAP writes a negative amount as -1,000.00, (1,000.00) or 1,000.00-.
export function amountOf(v: unknown, currency?: Currency): Minor | null {
  let s = text(v);
  if (!s) return null;
  const negative = /^\(.*\)$/.test(s) || /-$/.test(s);
  s = s.replace(/^\((.*)\)$/, "$1").replace(/-$/, "");
  const n = toMinor(s, currency || "MYR");
  return n == null ? null : negative ? -Math.abs(n) : n;
}
const isIso = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const refKey = (s: unknown): string => text(s).toUpperCase().replace(/\s+/g, "");
export const keyOf = (l: Record<string, unknown>): string =>
  KEY_FIELDS.map((k) => (k === "reference" ? refKey(l[k]) : text(l[k]))).join("|");
// A line's record id, made from its key: the same line always lands on the same record, so two uploads at
// the same moment cannot store it twice. (cyrb53: a 53-bit hash, the same in the browser and on the server.)
export function lineId(lineKey: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < lineKey.length; i++) {
    const c = lineKey.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return "c" + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export type ReadResult = {
  lines: Cji3Line[];
  malformed: { line: number; why: string }[];
  missing: string[];
  headers: string[];
  /** How the file's dates were read; `proven` when a date in it could only be read one way (13/04/2026). */
  dates: { order: DateOrder; proven: boolean };
  /** Set when the file's dates prove the opposite order to the one this file group is known to use. */
  dateConflict: string;
};
// A file's sheets -> its lines, the lines that could not be read (with their line numbers and why), and
// the columns it lacks. A file missing a required column gives no lines at all. The whole sheet is read,
// blank rows skipped (a blank row must not hide the lines under it: reviews LOG-07).
// `order` is the date order this file group is known to use (from an earlier file whose dates proved it):
// the same line must read the same way in every file (reviews LOG-06). A file whose own dates prove the
// other order is refused (`dateConflict`), rather than read wrongly.
export function readCji3(sheets: Sheet[] | null | undefined, { order: known }: { order?: DateOrder } = {}): ReadResult {
  const none = { dates: { order: known ?? ("mdy" as DateOrder), proven: false }, dateConflict: "" };
  const rows = tableIn(sheets || [], ["wbselement"], { throughBlankRows: true });
  if (!rows) return { lines: [], malformed: [], missing: REQUIRED.map((k) => LABEL[k]), headers: [], ...none };
  const headers = Object.keys(rows[0] || {}).filter((h) => h !== "_line");
  const has = (header: string) =>
    headers.some((h) => (header.endsWith("*") ? h.startsWith(header.slice(0, -1)) : h === header));
  const missing = COLUMNS.filter(([k, , h]) => REQUIRED.includes(k) && !has(h)).map(([, label]) => label);
  if (missing.length) return { lines: [], malformed: [], missing, headers, ...none };
  const values = rows.flatMap((r) => [cell(r, "postingdate"), cell(r, "documentdate")]);
  const detected = dateOrder(values);
  const proven = detected.sure && values.some((v) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(v));
  if (known && proven && detected.order !== known)
    return {
      lines: [],
      malformed: [],
      missing: [],
      headers,
      dates: { order: detected.order, proven },
      dateConflict: `This file writes its dates ${detected.order === "dmy" ? "day first" : "month first"}, but earlier files of this group wrote them ${known === "dmy" ? "day first" : "month first"}. Check the export settings, then upload again.`,
    };
  const order = known ?? detected.order;
  const lines: Cji3Line[] = [];
  const malformed: ReadResult["malformed"] = [];
  const seen = new Map<string, number>();
  for (const r of rows) {
    const l: Record<string, unknown> = Object.fromEntries(COLUMNS.map(([k, , h]) => [k, cell(r, h)]));
    l.currency = String(l.currency).toUpperCase();
    l.postingDate = toIsoDate(l.postingDate, order);
    l.documentDate = toIsoDate(l.documentDate, order);
    l.valueTranMinor = amountOf(l.valueTran, l.currency as string);
    l.valueObjMinor = amountOf(l.valueObj, (l.objectCurrency as string) || "MYR");
    l.valueCoAreaMinor = amountOf(l.valueCoArea, "MYR");
    const why: string[] = [];
    if (!l.wbs) why.push("no WBS Element");
    if (!/^[A-Z]{3}$/.test(l.currency as string)) why.push("no Transaction Currency");
    if (l.valueTranMinor == null)
      why.push(l.valueTran ? `Value TranCurr "${l.valueTran}" is not a number` : "no Value TranCurr");
    if (!isIso(l.postingDate as string)) why.push(`Posting Date "${l.postingDate}" is not a date`);
    if (l.documentDate && !isIso(l.documentDate as string)) why.push(`Document Date "${l.documentDate}" is not a date`);
    if (why.length) {
      malformed.push({ line: r._line, why: why.join("; ") });
      continue;
    }
    delete l.valueTran;
    delete l.valueObj;
    delete l.valueCoArea;
    const key = keyOf(l);
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    lines.push({ ...l, line: r._line, key, occurrence: n, lineKey: `${key}#${n}` } as Cji3Line);
  }
  return { lines, malformed, missing: [], headers, dates: { order, proven }, dateConflict: "" };
}

type Stored = { id: string; lineKey: string; [k: string]: unknown };
// What an upload does, given the lines already stored: each incoming line is added (new), skipped (already
// in, nothing changed) or updated (already in, other columns changed: `changes` lists them).
export function planCji3(stored: Stored[], incoming: Cji3Line[]) {
  const byKey = new Map(stored.map((s) => [s.lineKey, s]));
  const add: Cji3Line[] = [];
  const skip: { id: string; line: Cji3Line; changes: Change[] }[] = [];
  const update: { id: string; line: Cji3Line; changes: Change[] }[] = [];
  for (const l of incoming) {
    const was = byKey.get(l.lineKey);
    if (!was) {
      add.push(l);
      continue;
    }
    const changes = UPDATABLE.filter((k) => text(was[k]) !== text(l[k])).map((k) => ({
      field: LABEL[k] || k,
      old: show(k, was),
      new: show(k, l),
    }));
    (changes.length ? update : skip).push({ id: was.id, line: l, changes });
  }
  return { add, skip, update };
}

type InvoiceRef = {
  deletedAt?: string | null;
  status?: string;
  jdaName: string;
  invoiceNo?: string;
  projectCode: string;
};
// Which invoices a line could be the payment of: those of the file's JDAs whose number is the line's
// Reference (ignoring case and spaces), not rejected or deleted. When there are several (one invoice number
// billing several projects), the line's CO Object Name narrows them to its project.
export function candidatesFor<T extends InvoiceRef>(
  l: { reference: string; group: string; coObject?: string },
  invoices: T[],
): T[] {
  const ref = refKey(l.reference);
  if (!ref) return [];
  const same = invoices.filter(
    (e) => !e.deletedAt && e.status !== "rejected" && inGroup(l.group, e.jdaName) && refKey(e.invoiceNo) === ref,
  );
  if (same.length < 2 || !l.coObject) return same;
  const project = same.filter((e) => jdaKey(e.projectCode) === jdaKey(l.coObject));
  return project.length ? project : same;
}
// A line's amount in MYR, tax included (Val/COArea Crcy), as the invoice's taxed MYR is; or its own amount
// when it is in MYR; otherwise none (it cannot be compared).
export const lineMyr = (l: Pick<Cji3Line, "valueCoAreaMinor" | "currency" | "valueTranMinor">): Minor | null =>
  l.valueCoAreaMinor ?? (l.currency === "MYR" ? l.valueTranMinor : null) ?? null;
// What the lines add up to against the invoice: 'equal' only when they agree to the sen (no tolerance:
// owner, 2026-10-27), 'less' (part paid so far), 'more', or 'unknown' when a line has no amount. Any
// difference is left for a person to check ("Confirm invoice Paid").
export const TOLERANCE = (): Minor => 0;
export function paidAgainst(invoiceMinor: number, linesMinor: number): "equal" | "less" | "more" | "unknown" {
  if (!Number.isFinite(linesMinor) || !Number.isFinite(invoiceMinor)) return "unknown";
  const d = linesMinor - invoiceMinor;
  return Math.abs(d) <= TOLERANCE() ? "equal" : d < 0 ? "less" : "more";
}
// The vendor a line paid: the code in brackets at the end of its Name ("TriCipta AI - AA(AFED)" is AFED).
// A line must name the invoice's partner (or vendor) to pay it (owner, 2026-12-07: "yes", the vendor must
// match); one that names another, or none, is left for a person to check.
const vendorKey = (v: unknown): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
export const lineVendor = (name: unknown): string => /\(([^()]*)\)\s*$/.exec(String(name ?? ""))?.[1].trim() ?? "";
export function sameVendor(l: { name?: string }, invoice: { partner?: string; vendor?: string }): boolean {
  const v = vendorKey(lineVendor(l.name));
  return !!v && [invoice.partner, invoice.vendor].some((p) => vendorKey(p) === v);
}
export type MatchState =
  | "paid"
  | "linked"
  | "part_paid"
  | "amount_differs"
  | "vendor_differs"
  | "not_approved"
  | "incomplete"
  | "none"
  | "ambiguous"
  | "manual";
export const MATCH_LABEL: Record<MatchState, string> = {
  paid: "Matched: invoice Paid",
  linked: "Matched (invoice already Paid)",
  part_paid: "Part payment: the invoice is Paid when the rest arrives",
  amount_differs: "Matched, but the amount does not agree: check it",
  vendor_differs: "Matched, but the vendor in the line's Name is not the invoice's partner: check it",
  not_approved: "Invoice found, but not approved yet: it is paid as soon as it is approved",
  incomplete:
    "Invoice found, but it has no project or payment month yet: complete it (Invoice history > Edit), then Match again",
  none: "No invoice with this Reference",
  ambiguous: "Several invoices could match",
  manual: "Matched by hand",
};

const show = (k: string, l: Record<string, unknown>): string =>
  /Minor$/.test(k) ? (l[k] == null ? "" : fmt(l[k] as Minor)) : text(l[k]);
