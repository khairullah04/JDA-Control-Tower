// The invoices waiting for approval, as they stand in the company's Microsoft List (before approval;
// CJI3 is the evidence after payment). They arrive as rows of { column name: value }, from whichever
// source is switched on (src/lib/adapters: an export of the List now, the List itself through Microsoft
// Graph later), and become items by a column mapping worked out automatically (autoMapping).
// Pure functions: no database, no network.
import { toMinor, type Minor } from "./money";
import { isDate } from "./core";
import { dateOrder, toIsoDate, type Sheet } from "./sheets";

export type ListRow = Record<string, unknown>;
export type ListRows = { headers: string[]; rows: ListRow[] };
export type FieldKey =
  | "invoiceNo"
  | "partner"
  | "project"
  | "invoiceDate"
  | "amount"
  | "amountWithTax"
  | "currency"
  | "description"
  | "jda"
  | "proofs"
  | "id";
export type Mapping = Record<FieldKey, string>;
export type Proof = { label: string; url: string };
export type ListItem = {
  key: string;
  listId: string;
  invoiceNo: string;
  partner: string;
  /** The project's code in its JDA (AA, AB…), and the invoice's date as YYYY-MM-DD (owner, 2026-12-08: the List has
   *  both, so an invoice added to the tracker is complete). Older pulls have neither. */
  project?: string;
  invoiceDate?: string;
  /** The date as written, when it could be read day first or month first (03/04/2026): it is not used. */
  dateUnsure?: string;
  amountMinor: Minor | null; // before tax (or the only amount, when the List has one amount column)
  amountText: string;
  /** With tax, when the List has that column too (owner, 2026-11-20: the List has both). */
  withTaxMinor?: Minor | null;
  withTaxText?: string;
  currency: string;
  description: string;
  jda: string;
  proofs: Proof[];
  missing: string[];
};

// Our fields. `need`: the email cannot be sent without it (the others are asked about, not required).
export const LIST_FIELDS: { key: FieldKey; label: string; need?: boolean; like: string[] }[] = [
  {
    key: "invoiceNo",
    label: "Invoice No.",
    need: true,
    like: ["invoiceno", "invoicenumber", "invoice", "invno", "reference", "title"],
  },
  { key: "partner", label: "Partner", need: true, like: ["partner", "vendor", "supplier", "company"] },
  { key: "project", label: "Project", need: true, like: ["project", "projectcode", "projectname", "coobjectname"] },
  {
    key: "invoiceDate",
    label: "Invoice date",
    need: true,
    like: ["invoicedate", "dateofinvoice", "documentdate", "invoicedt"],
  },
  {
    key: "amount",
    label: "Amount",
    need: true,
    like: [
      "amount",
      "invoiceamount",
      "value",
      "total",
      "totalamount",
      "amountbeforetax",
      "amountexcltax",
      "amountexcludingtax",
      "amountexclsst",
      "beforetax",
      "netamount",
    ],
  },
  // The List's second amount column, with tax (owner, 2026-11-20). Found by its name only: never by content,
  // so a List with one amount column is read exactly as before.
  {
    key: "amountWithTax",
    label: "Amount with tax",
    like: [
      "amountwithtax",
      "amountincltax",
      "amountincludingtax",
      "amountaftertax",
      "amountinclsst",
      "aftertax",
      "withtax",
      "totalwithtax",
      "totalincltax",
      "grossamount",
    ],
  },
  { key: "currency", label: "Currency", like: ["currency", "curr", "ccy"] },
  { key: "description", label: "Description", like: ["description", "details", "remarks", "purpose"] },
  { key: "jda", label: "JDA", like: ["jda", "jdaname", "agreement"] },
  {
    key: "proofs",
    label: "Supporting documents",
    like: ["supportingdocuments", "supportingdocs", "proof", "proofs", "documents", "attachments", "links"],
  },
  { key: "id", label: "List item ID", like: ["id", "listitemid", "itemid"] },
];
const norm = (s: unknown): string =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
// A cell as text. Microsoft Graph gives some columns as objects (a hyperlink, a lookup, a choice).
type Rich = { Description?: string; Url?: string; LookupValue?: string; Label?: string };
const text = (v: unknown): string => {
  if (v == null) return "";
  if (typeof v !== "object") return String(v).trim();
  const o = v as Rich;
  return o.Description || o.Url || o.LookupValue || o.Label || "";
};
const filled = (c: unknown): boolean => !!String(c ?? "").trim();

// A row of headings and rows under it -> [{ heading: value }]. The first row with three or more filled
// cells is the heading row (an export may have a title above it).
export function rowsFromSheet(sheets: Sheet[] | undefined): ListRows {
  for (const { rows } of sheets || []) {
    const at = rows.findIndex((r) => r.filter(filled).length >= 3);
    if (at < 0) continue;
    const head = rows[at].map((c) => String(c ?? "").trim());
    const out = rows
      .slice(at + 1)
      .filter((r) => r.some(filled))
      .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""] as const).filter(([h]) => h)));
    return { headers: head.filter(Boolean), rows: out };
  }
  return { headers: [], rows: [] };
}

// Which List column is which, worked out automatically (nobody maps columns by hand). First by the
// column's name (exact usual names, then names containing a telling word), then, for what is still
// unfound, by what the column holds: web links (supporting documents), 3-letter codes (currency),
// "JDA n" (JDA), numbers (amount). A field still not found is simply missing on every row, and the
// "missing information" list says so before an email goes.
const NAME_HINTS: Record<FieldKey, RegExp> = {
  invoiceNo: /^(title)$|invoice.*(no|num|number|ref|id)$|^inv(no|num|number)$|^invoice$|^ref(erence)?(no)?$/,
  partner: /vendor|partner|supplier|company|payee|contractor/,
  project: /project|coobject/,
  invoiceDate: /invoicedate|documentdate|dateofinvoice|^date$/,
  amount: /amount|value|total|sum|price|cost|payable/,
  amountWithTax: /(with|incl|includ|after|plus).*(tax|sst|gst)|(tax|sst|gst)incl|gross/,
  currency: /^cur|currency|ccy/,
  description: /desc|detail|remark|note|purpose|scope|service|particular/,
  jda: /jda|agreement/,
  proofs: /support|proof|document|attach|link|evidence|url/,
  id: /^(id|itemid|listitemid)$/,
};
const CURRENCIES = new Set(
  "MYR USD SGD EUR GBP JPY AUD CNY IDR THB INR CHF CAD HKD NOK AED SAR QAR KRW BND".split(" "),
);
// An amount as people write it: "1,234.50", "RM 1,234.50", "USD 800", "(500.00)".
const AMOUNT = /^(RM|[A-Z]{3})?\s*\(?-?[\d,]+(\.\d+)?\)?$/i;
export function autoMapping(headers: string[], rows: ListRow[] = []): Mapping {
  const map = Object.fromEntries(LIST_FIELDS.map((f) => [f.key, ""])) as Mapping;
  const taken = new Set<string>();
  const give = (k: FieldKey, h: string) => {
    map[k] = h;
    taken.add(h);
  };
  for (const f of LIST_FIELDS) {
    const h = headers.find((x) => !taken.has(x) && f.like.includes(norm(x))); // exact usual names
    if (h) give(f.key, h);
  }
  for (const f of LIST_FIELDS) {
    if (map[f.key]) continue;
    const h = headers.find(
      (x) =>
        !taken.has(x) &&
        NAME_HINTS[f.key].test(norm(x)) &&
        !(f.key === "amount" && (NAME_HINTS.currency.test(norm(x)) || NAME_HINTS.amountWithTax.test(norm(x)))),
    );
    if (h) give(f.key, h);
  }
  const sample = (h: string) =>
    rows
      .slice(0, 50)
      .map((r) => r[h])
      .filter((v) => v != null && String(typeof v === "object" ? (v as Rich).Url || "" : v).trim());
  const share = (h: string, test: (v: unknown) => boolean) => {
    const v = sample(h);
    return v.length ? v.filter(test).length / v.length : 0;
  };
  const byContent: [FieldKey, (v: unknown) => boolean][] = [
    ["proofs", (v) => (typeof v === "object" && !!(v as Rich).Url) || /https?:\/\//i.test(String(v))],
    ["currency", (v) => CURRENCIES.has(String(v).trim().toUpperCase())],
    ["jda", (v) => /^jda\s*\d+$/i.test(String(v).trim())],
    ["amount", (v) => AMOUNT.test(String(v).trim()) && /\d{2,}/.test(String(v))],
  ];
  for (const [k, test] of byContent) {
    if (map[k]) continue;
    const h = headers.find((x) => !taken.has(x) && share(x, test) >= 0.6);
    if (h) give(k, h);
  }
  // one amount column only, named "with tax" ("Total Payable (incl. tax)"): it is THE amount, as before
  if (!map.amount && map.amountWithTax) [map.amount, map.amountWithTax] = [map.amountWithTax, ""];
  return map;
}
// The fields not found (for the note on the page).
export const notFound = (mapping: Mapping): string[] =>
  LIST_FIELDS.filter((f) => f.key !== "id" && f.key !== "amountWithTax" && !mapping[f.key]).map((f) => f.label);

// Proof links as the List holds them: a Hyperlink column ({ Url, Description }, or "url, description"
// in an export), or a text column with one link per line ("label | url", "[label](url)" or a bare url).
// Only http(s) addresses are kept: anything else is dropped (it would not open, or could be harmful).
export const isWebLink = (u: unknown): boolean => {
  try {
    return ["http:", "https:"].includes(new URL(String(u).trim()).protocol);
  } catch {
    return false;
  }
};
export function parseProofs(value: unknown): Proof[] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const link = value as Rich;
    if (!isWebLink(link.Url)) return [];
    const url = String(link.Url).trim();
    return [{ label: text(link.Description) === link.Url ? "" : text(link.Description), url }];
  }
  const out: Proof[] = [];
  const parts = (Array.isArray(value) ? value : String(value ?? "").split(/[\r\n;]+/))
    .map((p) => String(p).trim())
    .filter(Boolean);
  for (const part of parts) {
    let label = "";
    let url = part;
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^\[([^\]]*)\]\((\S+)\)$/))) [, label, url] = m;
    else if ((m = part.match(/^(.*?)\s*\|\s*(\S+)$/))) [, label, url] = m;
    else if ((m = part.match(/^(https?:\/\/\S+?),\s*(.+)$/i))) [, url, label] = m;
    if (isWebLink(url)) out.push({ label: label.trim() === url ? "" : label.trim(), url: url.trim() });
  }
  return out;
}

// Rows -> items, by the mapping. Each item says what it is missing, so the person is told before sending.
// An amount may carry its currency in front ("RM 1,234.50", "USD 800"): it is read off, and used as the
// currency when the List has no currency of its own for that row (reviews JDAM-09).
export function itemsFrom(rows: ListRow[], mapping: Mapping): ListItem[] {
  // the invoice dates' order (day or month first), from the whole column: 13/11/2026 proves day first
  const dates = mapping.invoiceDate ? rows.map((r) => dateText(r[mapping.invoiceDate])) : [];
  const order = dateOrder(dates);
  return rows.map((row, i) => {
    const get = (k: FieldKey) => (mapping[k] ? row[mapping[k]] : undefined);
    const writtenDate = mapping.invoiceDate ? dateText(get("invoiceDate")) : "";
    const rawAmount = text(get("amount"));
    const [, prefix = "", figure = ""] = rawAmount.match(AMOUNT_PREFIX) ?? [];
    const currency = currencyCode(text(get("currency"))) || currencyCode(prefix);
    const item: ListItem = {
      key: text(get("id")) || `row-${i + 1}-${norm(text(get("invoiceNo")))}`,
      listId: text(get("id")),
      invoiceNo: text(get("invoiceNo")),
      partner: text(get("partner")),
      project: text(get("project")),
      invoiceDate: writtenDate ? toIsoDate(writtenDate, order.order) : "",
      ...(writtenDate && !order.sure && !/^\d{4}-/.test(writtenDate) && { dateUnsure: writtenDate }),
      amountMinor: rawAmount ? toMinor(figure, currency || "MYR") : null,
      amountText: rawAmount,
      ...(mapping.amountWithTax && withTax(text(get("amountWithTax")), currency)),
      currency,
      description: text(get("description")),
      jda: text(get("jda")),
      proofs: parseProofs(get("proofs")),
      missing: [],
    };
    item.missing = missingOf(item, mapping);
    return item;
  });
}
// A date cell as text: a spreadsheet may give a real date (taken as the calendar day it shows).
const dateText = (v: unknown): string =>
  v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : text(v);
// A currency as people write it -> its code: "€" and "EUR" are one currency, so totals add up (owner,
// 2026-11-20: an email showed "€ 270,085.00" and "EUR 277,605.00" as two totals). Unknown text stays as
// written, in capitals, and is pointed out as not a currency.
const SYMBOLS: Record<string, string> = {
  RM: "MYR",
  "€": "EUR",
  EURO: "EUR",
  EUROS: "EUR",
  $: "USD",
  US$: "USD",
  USD$: "USD",
  S$: "SGD",
  "£": "GBP",
  "¥": "JPY",
  RINGGIT: "MYR",
};
export const currencyCode = (written: string): string => {
  const w = written.trim().toUpperCase().replace(/\.$/, "");
  return SYMBOLS[w] ?? w;
};
// "RM 1,234.50", "€ 270,085.00", "US$ 800", "EUR 1,000": the currency written in front of an amount
const AMOUNT_PREFIX = /^(RM|US\$|USD\$|S\$|[€$£¥]|[A-Z]{3})?\s*(.*)$/i;
// The with-tax amount, read like the amount ("RM 10,800.00" or "10,800.00").
function withTax(raw: string, currency: string): Pick<ListItem, "withTaxMinor" | "withTaxText"> {
  const [, , figure = ""] = raw.match(AMOUNT_PREFIX) ?? [];
  return { withTaxText: raw, withTaxMinor: raw ? toMinor(figure, currency || "MYR") : null };
}
// What an item lacks, in words, for the "are you sure" list.
export function missingOf(item: ListItem, mapping: Partial<Mapping> = {}): string[] {
  const out: string[] = [];
  if (!item.invoiceNo) out.push("Invoice No.");
  if (!item.partner) out.push("Partner");
  // Project and invoice date: a List without these columns is refused when it is read (saveListPull)
  if (mapping.project && !item.project) out.push("Project");
  const unsure = item.dateUnsure;
  if (!mapping.invoiceDate) {
    /* no column: nothing to say per item */
  } else if (!item.invoiceDate) out.push("Invoice date");
  else if (unsure)
    out.push(`Invoice date ("${unsure}" could be day or month first: please write it as YYYY-MM-DD in the List)`);
  else if (!isDate(item.invoiceDate)) out.push(`Invoice date ("${item.invoiceDate}" is not a date)`);
  if (!item.amountText) out.push("Amount");
  else if (item.amountMinor == null) out.push(`Amount ("${item.amountText}" is not a number)`);
  if (mapping.amountWithTax) {
    if (!item.withTaxText) out.push("Amount with tax");
    else if (item.withTaxMinor == null) out.push(`Amount with tax ("${item.withTaxText}" is not a number)`);
    else if (item.amountMinor != null && item.withTaxMinor < item.amountMinor)
      out.push("Amount with tax (it is less than the amount before tax)");
  }
  if (!item.currency) out.push("Currency");
  else if (!/^[A-Z]{3}$/.test(item.currency)) out.push(`Currency ("${item.currency}" is not a currency code)`);
  if (!item.description) out.push("Description");
  if (!item.proofs.length) out.push("Supporting documents");
  if (mapping.jda && !item.jda) out.push("JDA");
  return out;
}

// Whether an item belongs on a JDA's page: its JDA column names it ("JDA 1", "jda1"). With no JDA
// column mapped, the List is taken to be that JDA's own and every row shows.
export const inJda = (item: Pick<ListItem, "jda">, jdaName: string, mapping: Partial<Mapping> = {}): boolean =>
  !mapping.jda || norm(item.jda) === norm(jdaName);

// The selection: how many, and the total per currency (mixed currencies are never added together).
export function selectionTotals<T extends Pick<ListItem, "key" | "amountMinor" | "currency">>(
  items: T[],
  selected: Set<string>,
): { count: number; chosen: T[]; byCurrency: { currency: string; minor: Minor }[] } {
  const chosen = items.filter((i) => selected.has(i.key));
  const by = new Map<string, Minor>();
  for (const i of chosen)
    if (i.amountMinor != null) by.set(i.currency || "?", (by.get(i.currency || "?") || 0) + i.amountMinor);
  const byCurrency = [...by].sort(([a], [b]) => a.localeCompare(b)).map(([currency, minor]) => ({ currency, minor }));
  return { count: chosen.length, chosen, byCurrency };
}

// Whether an invoice in the tracker is this List item (reviews JDAM-06): the same List item id when the
// List gives one, or the same JDA + partner + invoice number. The number alone is not enough: two
// partners may each have an invoice "001". Spaces and capitals in a number or a partner do not count.
export const numberKey = (v: unknown): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/\s+/g, "");
type Tracked = {
  jdaId?: string;
  partner?: string;
  invoiceNo?: string;
  listItemId?: unknown;
  deletedAt?: string | null;
};
export function sameInvoice(
  item: Pick<ListItem, "listId" | "partner" | "invoiceNo">,
  jdaId: string,
  invoice: Tracked,
): boolean {
  if (invoice.deletedAt || invoice.jdaId !== jdaId) return false;
  if (item.listId && invoice.listItemId === item.listId) return true;
  return (
    !!numberKey(item.invoiceNo) &&
    numberKey(invoice.invoiceNo) === numberKey(item.invoiceNo) &&
    numberKey(invoice.partner) === numberKey(item.partner)
  );
}
// What stops an item from being emailed (owner, 2026-11-20: "before any invoices are forwarded to the boss
// every field must be completed first"): everything it lacks (missingOf), and an amount of zero or less.
export const cannotSend = (
  item: Pick<ListItem, "invoiceNo" | "partner" | "amountMinor"> & { missing?: string[] },
): string[] => [
  ...(item.missing ?? missingOf({ ...EMPTY_ITEM, ...item })),
  ...(item.amountMinor != null && item.amountMinor <= 0 ? ["Amount (it must be more than zero)"] : []),
];
const EMPTY_ITEM: ListItem = {
  key: "",
  listId: "",
  invoiceNo: "",
  partner: "",
  amountMinor: null,
  amountText: "",
  currency: "",
  description: "",
  jda: "",
  proofs: [],
  missing: [],
};

// How long an uploaded List file is kept (owner, 2026-11-19): the files come weekly, so one is kept until
// the end of Sunday, Malaysia time (UTC+8), or until a new file replaces it or someone deletes it. A file
// uploaded on a Sunday is that new week's file: it is kept until the end of the NEXT Sunday.
// Returns the moment it stops being shown (Monday 00:00 Malaysia time), as an ISO time in UTC.
const MYT_MS = 8 * 3600_000;
export function listFileExpiry(uploadedAt: string): string {
  const local = new Date(Date.parse(uploadedAt) + MYT_MS); // read as UTC = Malaysia's wall clock
  const toSunday = (7 - local.getUTCDay()) % 7 || 7; // 0 = Sunday
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + toSunday + 1);
  return new Date(mondayLocal - MYT_MS).toISOString();
}
/** The Sunday a file is kept until, as DD/MM/YYYY (Malaysia time). */
export const listFileLastDay = (uploadedAt: string): string => {
  const sunday = new Date(Date.parse(listFileExpiry(uploadedAt)) + MYT_MS - 86_400_000);
  return `${String(sunday.getUTCDate()).padStart(2, "0")}/${String(sunday.getUTCMonth() + 1).padStart(2, "0")}/${sunday.getUTCFullYear()}`;
};
