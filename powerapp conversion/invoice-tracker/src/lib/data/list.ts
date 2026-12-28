import "server-only";
import { db } from "@/lib/firebase/admin";
import { mailer, type ListSource } from "@/lib/adapters";
import { markOutboxSent } from "@/lib/adapters/mail-outbox";
import { STATUS_LABEL, type Status } from "@/lib/finance/core";
import { addresses, emailHtml, subjectFor } from "@/lib/finance/email";
import {
  autoMapping,
  currencyCode,
  itemsFrom,
  LIST_FIELDS,
  listFileExpiry,
  listFileLastDay,
  missingOf,
  numberKey,
  parseProofs,
  sameInvoice,
  type ListItem,
  type ListRows,
  type Mapping,
} from "@/lib/finance/list";
import { build, type RecordInput } from "@/lib/finance/core";
import { fmt, toMinor } from "@/lib/finance/money";
import { stageOf, type Stage } from "@/lib/finance/workflow";
import { JDAS } from "@/lib/jdas";
import { audit, COLL, FinanceError, hashId, now, ref, transact } from "./base";
import { listProjects, type Project } from "./projects";
import { getSettings } from "./settings";
import { createRecords, getRecord, listRecords, type StoredRecord } from "./records";
import { moveStage, type May } from "./stages";
import { withTimeLimit } from "./time-limit";

// Invoices from the company's Microsoft List, and the email that asks the Project Lead to approve them.
//
//   1. The List is read (an export now, Microsoft Graph later: src/lib/adapters) and kept as it was read,
//      so the page and the email work from the server's copy, never from what a browser sends back.
//   2. A person picks invoices of one JDA. Each becomes an invoice in the tracker (Pending, and marked
//      incomplete until someone gives it a project and a date), unless it is already there.
//   3. The email is written into the outbox. Only once it has really gone (sent by Microsoft Graph, or the
//      person says they sent it from Outlook) are its invoices marked "Pending Lead approval" (reviews
//      JDAM-03). The same invoices can be emailed again at any time.

export type PulledItem = ListItem & { jdaId: string };
export type ListPull = {
  at: string;
  by: string;
  source: "file" | "graph";
  fileName: string;
  headers: string[];
  mapping: Mapping;
  items: PulledItem[];
};
const PULL = "current";
const MAX_ITEMS = 2000;
const MAX_PULL_BYTES = 900_000; // a document holds 1 MiB
const MAX_PER_EMAIL = 50;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const jdaOf = (written: string): string => JDAS.find((j) => norm(j.name) === norm(written))?.id ?? "";

export type PullSummary = { total: number; perJda: Record<string, number>; unplaced: number };
/** What changed in the List since the last reading, item by item (by the List item's id). */
export type ListChanges = { added: number; changed: number; removed: number; first: boolean };
export function changesBetween(before: PulledItem[] | undefined, after: PulledItem[]): ListChanges {
  if (!before) return { added: after.length, changed: 0, removed: 0, first: true };
  const was = new Map(before.map((i) => [i.key, JSON.stringify(i)]));
  const now = new Set(after.map((i) => i.key));
  return {
    added: after.filter((i) => !was.has(i.key)).length,
    changed: after.filter((i) => was.has(i.key) && was.get(i.key) !== JSON.stringify(i)).length,
    removed: before.filter((i) => !now.has(i.key)).length,
    first: false,
  };
}
const summary = (items: PulledItem[]): PullSummary => ({
  total: items.length,
  perJda: Object.fromEntries(JDAS.map((j) => [j.id, items.filter((i) => i.jdaId === j.id).length])),
  unplaced: items.filter((i) => !i.jdaId).length,
});

// Keeps what was just read from the List, replacing the last reading. The List must say which JDA each
// invoice belongs to (reviews JDAL-07): without that column, one JDA's invoices would show under another.
export async function saveListPull(
  found: ListRows,
  from: { source: ListPull["source"]; fileName?: string },
  actor: string,
): Promise<PullSummary & { changes: ListChanges }> {
  if (!found.rows.length) throw new FinanceError("No invoices were found in the List.");
  const mapping = autoMapping(found.headers, found.rows);
  const lacking = LIST_FIELDS.filter((f) => (f.need || f.key === "jda") && !mapping[f.key]).map((f) => f.label);
  if (lacking.length)
    throw new FinanceError(
      "The List cannot be used as it is: some columns were not found. Add them to the List (or name them as below), then read it again.",
      400,
      lacking.map((label) => `No column for: ${label}`),
    );
  if (found.rows.length > MAX_ITEMS)
    throw new FinanceError(
      `The List has ${found.rows.length.toLocaleString("en")} items; at most ${MAX_ITEMS.toLocaleString("en")} can be read at a time. Please use a view of the List that leaves out the settled ones.`,
    );
  const items: PulledItem[] = itemsFrom(found.rows, mapping).map((i) => ({ ...i, jdaId: jdaOf(i.jda) }));
  const pull: ListPull = {
    at: now(),
    by: actor,
    source: from.source,
    fileName: String(from.fileName ?? "").slice(0, 200),
    headers: found.headers,
    mapping,
    items,
  };
  if (Buffer.byteLength(JSON.stringify(pull), "utf8") > MAX_PULL_BYTES)
    throw new FinanceError(
      "The List is too large to keep. Please use a view of the List that leaves out the settled ones.",
    );
  const changes = await transact(async (tx) => {
    const before = (await tx.get(ref(COLL.listPulls, PULL))).data() as ListPull | undefined;
    tx.set(ref(COLL.listPulls, PULL), pull);
    const changes = changesBetween(before?.items, items);
    // the List read again with nothing changed in it is not worth a line in the audit log
    if (before && JSON.stringify(before.items) === JSON.stringify(items)) return changes;
    audit(tx, {
      by: actor,
      kind: "list",
      entityId: PULL,
      ref: "Microsoft List",
      jdaId: "",
      projectId: "",
      action: "import",
      changes: [
        { field: "Invoices read", old: "", new: String(items.length) },
        ...(changes.first
          ? []
          : [
              {
                field: "Changes",
                old: "",
                new: `${changes.added} new, ${changes.changed} changed, ${changes.removed} gone`,
              },
            ]),
      ],
    });
    return changes;
  });
  return { ...summary(items), changes };
}

// The Approvals page reads the List where it lives each time it is opened. A reading made in the last
// minute is used as it is, so saving or sending on the page does not read the List again straight away.
// When Microsoft cannot be reached, the last reading stays and `problem` says why.
export const FRESH_FOR_MS = 60_000;
export async function refreshListPull(
  source: ListSource,
  actor: string,
  { force = false, maxAgeMs = FRESH_FOR_MS }: { force?: boolean; maxAgeMs?: number } = {},
): Promise<{ read: boolean; problem?: string; changes?: ListChanges }> {
  const last = await getListPull();
  if (!force && last && last.source === source.name && Date.now() - Date.parse(last.at) < maxAgeMs)
    return { read: false };
  try {
    const out = await saveListPull(await source.rows(), { source: source.name }, actor);
    await syncListToTracker(actor);
    return { read: true, changes: out.changes };
  } catch (e) {
    if (e instanceof FinanceError) return { read: false, problem: [e.message, ...e.details].join(" ") };
    throw e;
  }
}

// The List as last read. An uploaded file is kept until the end of Sunday (listFileExpiry), then it is
// cleared here, the first time anyone asks after that, with a line in the audit log.
export async function getListPull(): Promise<ListPull | null> {
  const snap = await withTimeLimit(ref(COLL.listPulls, PULL).get());
  const pull = (snap.data() as ListPull | undefined) ?? null;
  if (pull?.source === "file" && Date.now() >= Date.parse(listFileExpiry(pull.at))) {
    await clearListPull("system", `the week ended (kept until ${listFileLastDay(pull.at)})`, pull.at).catch(() => {});
    return null;
  }
  return pull;
}

// Deletes the List as last read (owner, 2026-11-19: a Delete button; the weekly file is replaced). Invoices
// already taken into the tracker and approval requests already written stay. `onlyIf`: clear it only if it
// is still the reading from that time (so an automatic clearing never removes a file uploaded meanwhile).
export async function clearListPull(actor: string, why = "deleted", onlyIf?: string): Promise<boolean> {
  return transact(async (tx) => {
    const r = ref(COLL.listPulls, PULL);
    const pull = (await tx.get(r)).data() as ListPull | undefined;
    if (!pull || (onlyIf && pull.at !== onlyIf)) return false;
    tx.delete(r);
    audit(tx, {
      by: actor,
      kind: "list",
      entityId: PULL,
      ref: `List file ${pull.fileName || "(the List)"}`,
      jdaId: "",
      projectId: "",
      action: "delete",
      changes: [
        { field: "List file", old: `${pull.fileName || pull.source}, ${pull.items.length} invoices`, new: why },
      ],
    });
    return true;
  });
}

/** One approval request: which invoices it asked about, to whom, and whether it has gone. */
export type ListEmail = {
  id: string; // the same id as its message in the outbox
  at: string;
  by: string;
  jdaId: string;
  subject: string;
  to: string;
  cc: string;
  invoices: { id: string; invoiceNo: string; key: string }[];
  skipped: Skipped[];
  sentAt: string | null;
  sentBy?: string;
};
export type Skipped = { invoiceNo: string; why: string };
export async function listEmailLog(jdaId: string): Promise<ListEmail[]> {
  const snap = await withTimeLimit(db().collection(COLL.listEmails).where("jdaId", "==", jdaId).get());
  return snap.docs
    .map((d) => d.data() as ListEmail)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 50);
}

// Who the request goes to, per JDA: what was used last time, offered again next time.
export type Recipients = { to: string; cc: string; leadName: string; senderName: string; senderTitle: string };
const DEFAULTS = "approvalEmail";
export async function approvalRecipients(jdaId: string, sender = ""): Promise<Recipients> {
  const snap = await withTimeLimit(ref(COLL.settings, DEFAULTS).get());
  const me = (snap.get("senders") as Record<string, { name?: string; title?: string }> | undefined)?.[hashId(sender)];
  return {
    to: "",
    cc: "",
    leadName: "",
    ...(snap.get(jdaId) as Partial<Recipients> | undefined),
    senderName: me?.name ?? "",
    senderTitle: me?.title ?? "",
  };
}

/** A List item of one JDA, with what the tracker already knows about it. */
export type ListViewRow = {
  item: PulledItem;
  cannot: string[]; // why it cannot be emailed at all: the List's fields and the tracker's (owner, 2026-12-07)
  ready: boolean; // nothing missing: on the Ready tab; otherwise on the Incomplete tab (owner, 2026-12-08)
  invoices: { id: string; status: Status; stage: Stage; incomplete: boolean }[];
  emailedAt: string; // the last request that included it and has gone
  writtenAt: string; // the last request written for it that has not gone yet
};
export async function listView(jdaId: string): Promise<{
  pull: ListPull | null;
  summary: PullSummary;
  rows: ListViewRow[];
  emails: ListEmail[];
  projects: Project[];
}> {
  const [pull, invoices, deleted, emails, ctx] = await Promise.all([
    getListPull(),
    listRecords("entry", { jdaId }),
    listRecords("entry", { jdaId, deleted: true }),
    listEmailLog(jdaId),
    contextFor(jdaId),
  ]);
  const items = pull?.items ?? [];
  const rows = items
    .filter((i) => i.jdaId === jdaId)
    .map((listed): ListViewRow => {
      const mine = mineOf(listed, jdaId, invoices);
      const item = asVerified(listed, mine);
      const ids = new Set(mine.map((e) => e.id));
      const about = emails.filter((m) => m.invoices.some((v) => ids.has(v.id)));
      // in the tracker: the tracker's invoice decides; not in it: what the item lacks (it waits, on Incomplete)
      const cannot = mine.length
        ? trackerGaps(mine)
        : mineOf(listed, jdaId, deleted).length
          ? ["Deleted in Invoices (restore it there to email it)"]
          : check(listed, jdaId, {}, ctx).gaps;
      return {
        item,
        cannot: cannot.length || mine.length ? cannot : ["Not in the tracker yet"],
        ready: !!mine.length && !cannot.length,
        invoices: mine.map((e) => ({
          id: e.id,
          status: e.status as Status,
          stage: stageOf(e),
          incomplete: !!e.missing?.length,
        })),
        emailedAt: about.find((m) => m.sentAt)?.sentAt ?? "",
        writtenAt: about.find((m) => !m.sentAt)?.at ?? "",
      };
    });
  return { pull, summary: summary(items), rows, emails, projects: ctx.projects };
}

const OPEN: Stage[] = ["received", "with_pm", "pending_lead"];

// What the tracker still lacks before an invoice may be emailed (owner, 2026-12-07: "everything" complete first):
// it must be in the tracker, and its invoice there complete (project, invoice date, payment month, rate…).
export function trackerGaps(invoices: StoredRecord[]): string[] {
  if (!invoices.length) return ["Not in the tracker yet"];
  const open = invoices.filter((e) => OPEN.includes(stageOf(e)));
  return [...new Set(open.flatMap((e) => (e.missing ?? []).map(String)))].map((m) => `In the tracker: ${m}`);
}

// The tax of an invoice taken from the List (owner, 2026-11-20: the List has an amount before tax AND an
// amount with tax). With both: the amount is before tax, the tax rate is what the two imply, and for MYR the
// total with tax is kept exactly as the List has it (CJI3 must match it to the sen, so it is never
// recalculated and rounded). With one amount column only: it is taken as it stands, with 0% tax.
// A foreign-currency invoice keeps the List's total with tax in its own currency (`gross`): no rate to MYR, which
// comes from CJI3 when it is paid (owner, 2026-12-08).
function listTax(item: ListItem): { taxRate: string; grossMyr?: string; gross?: string } {
  const net = item.amountMinor;
  const gross = item.withTaxMinor;
  if (net == null || net <= 0 || gross == null || gross < net) return { taxRate: "0" };
  const taxRate = (Math.round(((gross - net) / net) * 10000) / 100).toString(); // e.g. 8, or 6.5
  const currency = item.currency || "MYR";
  return currency === "MYR"
    ? { taxRate, grossMyr: fmt(gross, "MYR", true) }
    : { taxRate, gross: fmt(gross, currency, true) };
}
const draftId = (jdaId: string, item: ListItem) =>
  `list-${hashId([jdaId, numberKey(item.partner), numberKey(item.invoiceNo)].join("|"))}`;
// The tracker's invoices for a List item: the same item (List id, or JDA + partner + number), or the one made from
// it (its id comes from the item as the List has it, so it is found again after its number was corrected here).
const mineOf = (item: PulledItem, jdaId: string, invoices: StoredRecord[]) =>
  invoices.filter((e) => sameInvoice(item, jdaId, e) || e.id === draftId(jdaId, item));

/** What a person typed on the Incomplete tab to complete a List item (owner, 2026-12-08). Text, as typed. */
export type ListFix = Partial<
  Record<
    | "invoiceNo"
    | "partner"
    | "project"
    | "invoiceDate"
    | "amount"
    | "amountWithTax"
    | "currency"
    | "description"
    | "proofs",
    string
  >
>;
const typed = (v: string | undefined) => v !== undefined;
// The item with what was typed over it.
function fixed(item: PulledItem, fix: ListFix): PulledItem {
  const currency = typed(fix.currency) ? currencyCode(fix.currency!) : item.currency;
  const money = (raw: string) =>
    raw.trim() ? toMinor(raw.replace(/^[A-Z$€£¥]{1,3}\s*/i, ""), currency || "MYR") : null;
  return {
    ...item,
    invoiceNo: typed(fix.invoiceNo) ? fix.invoiceNo!.trim() : item.invoiceNo,
    partner: typed(fix.partner) ? fix.partner!.trim() : item.partner,
    project: typed(fix.project) ? fix.project!.trim() : item.project,
    ...(typed(fix.invoiceDate) && { invoiceDate: fix.invoiceDate!.trim(), dateUnsure: undefined }),
    ...(typed(fix.amount) && { amountText: fix.amount!.trim(), amountMinor: money(fix.amount!) }),
    ...(typed(fix.amountWithTax) && {
      withTaxText: fix.amountWithTax!.trim(),
      withTaxMinor: money(fix.amountWithTax!),
    }),
    currency,
    description: typed(fix.description) ? fix.description!.trim() : item.description,
    proofs: typed(fix.proofs) ? parseProofs(fix.proofs) : item.proofs,
  };
}
type Context = { projects: Project[]; settings: Awaited<ReturnType<typeof getSettings>> };
const contextFor = async (jdaId: string): Promise<Context> => ({
  projects: await listProjects(jdaId),
  settings: await getSettings(),
});
// Whether a List item (with any fix typed over it) is complete: in the List's terms (every field) and in the
// tracker's (a project of this JDA, a real date, a rate to MYR for a foreign currency…). Nothing is written.
// `input`: the invoice it becomes, when complete.
function check(
  item: PulledItem,
  jdaId: string,
  fix: ListFix,
  { projects, settings }: Context,
): { item: PulledItem; gaps: string[]; input: RecordInput } {
  const it = fixed(item, fix);
  const withTax = item.withTaxText !== undefined || typed(fix.amountWithTax);
  const listGaps = [
    ...missingOf(it, { project: "x", invoiceDate: "x", amountWithTax: withTax ? "x" : "" }),
    ...(it.amountMinor != null && it.amountMinor <= 0 ? ["Amount (it must be more than zero)"] : []),
  ];
  const project = it.project ? projects.find((p) => numberKey(p.name) === numberKey(it.project)) : undefined;
  if (it.project && !project)
    listGaps.push(`Project "${it.project}" is not one of this JDA's projects (add it in Projects, or correct it here)`);
  const input: RecordInput = {
    jdaId,
    invoiceNo: it.invoiceNo,
    partner: it.partner,
    vendor: it.partner,
    projectId: project?.id ?? "",
    documentDate: it.invoiceDate ?? "",
    currency: it.currency,
    amount: it.amountMinor == null ? "" : fmt(it.amountMinor, it.currency || "MYR", true),
    ...listTax(it),
    description: it.description,
    remarks: "From the Microsoft List",
    fileUrl: it.proofs[0]?.url ?? "",
  };
  if (listGaps.length) return { item: it, gaps: listGaps, input };
  // the tracker's own rules, as a save would apply them (the rate to MYR above all)
  const { errors } = build(
    "entry",
    { ...input, jdaName: JDAS.find((j) => j.id === jdaId)?.name ?? "", projectCode: project?.name ?? "" },
    null,
    settings,
  );
  return { item: it, gaps: errors, input };
}

// Takes one complete List item into the tracker. Its id comes from the item, so two people taking the same item
// at the same moment cannot make two invoices.
async function takeIn(
  item: PulledItem,
  jdaId: string,
  done: { item: PulledItem; input: RecordInput },
  actor: string,
  edited: boolean,
): Promise<StoredRecord> {
  const id = draftId(jdaId, item);
  try {
    const [made] = await createRecords("entry", [done.input], actor, [
      {
        id,
        extra: {
          source: "list",
          listItemId: item.listId,
          proofs: done.item.proofs,
          // completed on the Incomplete tab: the item as verified, which the email then shows
          ...(edited && { listEdits: listFields(done.item) }),
        },
      },
    ]);
    return made;
  } catch (e) {
    // someone else took the same item this very moment: theirs is the invoice
    const theirs = e instanceof FinanceError && e.status === 409 ? await getRecord("entry", id) : null;
    if (theirs && !theirs.deletedAt) return theirs;
    throw e;
  }
}
const listFields = (i: ListItem) => ({
  invoiceNo: i.invoiceNo,
  partner: i.partner,
  project: i.project ?? "",
  invoiceDate: i.invoiceDate ?? "",
  amountMinor: i.amountMinor,
  amountText: i.amountText,
  ...(i.withTaxMinor !== undefined && { withTaxMinor: i.withTaxMinor, withTaxText: i.withTaxText ?? "" }),
  currency: i.currency,
  description: i.description,
  proofs: i.proofs,
});
// The item as the tracker has it: what was verified on the Incomplete tab, over the List's own values.
const asVerified = (item: PulledItem, mine: StoredRecord[]): PulledItem => {
  const edits = mine.find((e) => e.listEdits)?.listEdits as Partial<ListItem> | undefined;
  return edits ? { ...item, ...edits, missing: [] } : item;
};

// Every List item that is complete goes into the tracker by itself, when the List is read and when the page opens
// (so an item waiting for a project added since is taken in then). An incomplete one does not: it waits on the
// Incomplete tab until someone completes it there and presses Verify (owner, 2026-12-08: "incomplete shit wont go
// in the tracker direct, not until everything is filled"). One deleted in Invoices is not made again.
export async function syncListToTracker(
  actor: string,
  jdaIds: string[] = JDAS.map((j) => j.id),
): Promise<{ added: string[] }> {
  const items = (await getListPull())?.items ?? [];
  const added: string[] = [];
  for (const jdaId of jdaIds) {
    const mineHere = items.filter((i) => i.jdaId === jdaId);
    if (!mineHere.length) continue;
    const [known, deleted, ctx] = await Promise.all([
      listRecords("entry", { jdaId }),
      listRecords("entry", { jdaId, deleted: true }),
      contextFor(jdaId),
    ]);
    for (const item of mineHere) {
      if (mineOf(item, jdaId, known).length || mineOf(item, jdaId, deleted).length) continue;
      const done = check(item, jdaId, {}, ctx);
      if (done.gaps.length) continue;
      await takeIn(item, jdaId, done, actor, false);
      added.push(item.invoiceNo);
    }
  }
  return { added };
}

// Verify, on the Incomplete tab: the item with what was typed over it. Complete: it goes into the tracker (and
// shows on the Ready tab). Not: nothing is saved, and what is still missing is said.
export async function verifyListItem(
  input: { jdaId: string; key: string; fix: ListFix },
  actor: string,
): Promise<StoredRecord> {
  const pull = await getListPull();
  const item = (pull?.items ?? []).find((i) => i.jdaId === input.jdaId && i.key === input.key);
  if (!item) throw new FinanceError("That invoice is no longer in the List. Please read the List again.", 404);
  const [known, deleted, ctx] = await Promise.all([
    listRecords("entry", { jdaId: input.jdaId }),
    listRecords("entry", { jdaId: input.jdaId, deleted: true }),
    contextFor(input.jdaId),
  ]);
  if (mineOf(item, input.jdaId, known).length)
    throw new FinanceError(`${item.invoiceNo || "This invoice"} is already in the tracker.`, 409);
  if (mineOf(item, input.jdaId, deleted).length)
    throw new FinanceError(`${item.invoiceNo || "This invoice"} was deleted in Invoices. Restore it there first.`, 409);
  const done = check(item, input.jdaId, input.fix, ctx);
  if (done.gaps.length) throw new FinanceError("Not complete yet. Still missing:", 400, done.gaps);
  return takeIn(item, input.jdaId, done, actor, true);
}

export type RequestResult = {
  emailId: string;
  subject: string;
  delivered: boolean;
  problem?: string;
  included: number;
  created: number;
  skipped: Skipped[];
  refused: Skipped[]; // sent, but the invoice could not be marked (a role, or it changed meanwhile)
};
const ADDRESS = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

// Writes the approval request for the chosen List items of one JDA.
export async function requestApproval(
  input: {
    jdaId: string;
    keys: string[];
    to?: string;
    cc?: string;
    leadName?: string;
    senderName?: string;
    senderTitle?: string;
  },
  actor: { email: string; name: string },
  may: May = () => "",
): Promise<RequestResult> {
  const jda = JDAS.find((j) => j.id === input.jdaId);
  if (!jda) throw new FinanceError("Please select a JDA.");
  const to = String(input.to ?? "").trim();
  const cc = String(input.cc ?? "").trim();
  const leadName = String(input.leadName ?? "").trim();
  const senderName = String(input.senderName ?? "").trim();
  const senderTitle = String(input.senderTitle ?? "")
    .trim()
    .slice(0, 120);
  // every field of the request is needed before it goes to the Project Lead (owner, 2026-11-20)
  const blank = [
    ...(to ? [] : ["To (the Project Lead's email)"]),
    ...(leadName ? [] : ["the Project Lead's name"]),
    ...(senderName ? [] : ["your full name"]),
    ...(senderTitle ? [] : ["your designation"]),
  ];
  if (blank.length) throw new FinanceError(`Please fill in ${blank.join(", ")} before writing the request.`);
  const wrong = [...addresses(to), ...addresses(cc)].filter((a) => !ADDRESS.test(a));
  if (wrong.length)
    throw new FinanceError(
      "Check the email addresses (separate several with a comma).",
      400,
      wrong.map((a) => `Not an email address: ${a}`),
    );
  const pull = await getListPull();
  const want = new Set(input.keys);
  const chosen = (pull?.items ?? []).filter((i) => i.jdaId === jda.id && want.has(i.key));
  if (!chosen.length) throw new FinanceError("Please select at least one invoice from the List.");
  if (chosen.length > MAX_PER_EMAIL)
    throw new FinanceError(
      `At most ${MAX_PER_EMAIL} invoices can be included in one email. Please send the remainder in a separate email.`,
    );

  const known = await listRecords("entry", { jdaId: jda.id });
  const skipped: Skipped[] = [];
  const included: { item: PulledItem; ids: string[] }[] = [];
  const created = 0; // nothing is made here any more: an invoice is added and completed before it is emailed
  for (const listed of chosen) {
    const mine = mineOf(listed, jda.id, known);
    const item = asVerified(listed, mine); // as completed on the Incomplete tab, when it was
    const invoiceNo = item.invoiceNo || "(no number)";
    const cannot = trackerGaps(mine);
    if (cannot.length) {
      skipped.push({ invoiceNo, why: `is incomplete: ${cannot.join("; ")}` });
      continue;
    }
    const open = mine.filter((e) => OPEN.includes(stageOf(e)));
    if (!open.length) skipped.push({ invoiceNo, why: `is already ${STATUS_LABEL[mine[0].status as Status]}` });
    else included.push({ item, ids: open.map((e) => e.id) });
  }
  if (!included.length)
    throw new FinanceError(
      "None of the chosen invoices can be emailed.",
      400,
      skipped.map((s) => `${s.invoiceNo} ${s.why}`),
    );

  const subject = subjectFor(jda.name, included.length);
  const html = emailHtml({
    jdaName: jda.name,
    items: included.map((i) => i.item),
    recipient: leadName,
    sender: senderName,
    senderTitle,
  });
  const sent = await mailer().send({ by: actor.email, jdaId: jda.id, to, cc, subject, html });
  const email: ListEmail = {
    id: sent.id,
    at: now(),
    by: actor.email,
    jdaId: jda.id,
    subject,
    to,
    cc,
    invoices: included.flatMap((i) => i.ids.map((id) => ({ id, invoiceNo: i.item.invoiceNo, key: i.item.key }))),
    skipped,
    sentAt: null,
  };
  await transact(async (tx) => {
    tx.set(ref(COLL.listEmails, email.id), email);
    tx.set(
      ref(COLL.settings, DEFAULTS),
      // the recipients per JDA, and each sender's own name and designation, offered again next time
      { [jda.id]: { to, cc, leadName }, senders: { [hashId(actor.email)]: { name: senderName, title: senderTitle } } },
      { merge: true },
    );
  });
  const refused = sent.delivered ? (await markEmailSent(email.id, actor.email, may)).refused : [];
  return {
    emailId: email.id,
    subject,
    delivered: sent.delivered,
    problem: sent.problem,
    included: included.length,
    created,
    skipped,
    refused,
  };
}

// The request has gone: by Microsoft Graph, or the person sent it from Outlook and says so. Its invoices
// become "Pending Lead approval", each with its history line. Safe to run again: an invoice already
// there is left as it is, and the time it was first marked stays.
export async function markEmailSent(
  emailId: string,
  actor: string,
  may: May = () => "",
): Promise<{ moved: number; refused: Skipped[] }> {
  const email = await transact(async (tx) => {
    const snap = await tx.get(ref(COLL.listEmails, emailId));
    const found = snap.data() as ListEmail | undefined;
    if (!found) throw new FinanceError("That email is no longer in the list of requests.", 404);
    if (!found.sentAt) tx.update(ref(COLL.listEmails, emailId), { sentAt: now(), sentBy: actor });
    return found;
  });
  await markOutboxSent(emailId);
  const refused: Skipped[] = [];
  let moved = 0;
  for (const { id, invoiceNo } of email.invoices) {
    const steps: [Stage, Stage, string][] = [
      ["received", "with_pm", "Taken from the Microsoft List"],
      ["with_pm", "pending_lead", `Emailed to the Project Lead: ${email.subject}`],
    ];
    for (const [from, to, note] of steps) {
      const invoice = await getRecord("entry", id);
      if (!invoice || invoice.deletedAt || stageOf(invoice) !== from) continue;
      const out = await moveStage([id], to, { note, may }, actor);
      if (out.refused.length) {
        refused.push({ invoiceNo, why: out.refused[0].why });
        break;
      }
      if (to === "pending_lead") moved++;
    }
  }
  return { moved, refused };
}
