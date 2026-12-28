"use server";
import { act, text, type ActionResult } from "@/lib/actions";
import { FinanceError } from "@/lib/data/base";
import { listDirect, listUpload } from "@/lib/adapters";
import { mayMove } from "@/lib/auth/roles";
import {
  clearListPull,
  markEmailSent,
  refreshListPull,
  requestApproval,
  saveListPull,
  syncListToTracker,
  verifyListItem,
  type ListChanges,
  type ListFix,
} from "@/lib/data/list";

// The Microsoft List: read it, write the approval request for chosen invoices, and say a request has gone.

export async function readList(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return act(
    async (user) => {
      const file = form.get("file");
      const upload =
        file instanceof File && file.size
          ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }
          : undefined;
      // a file chosen: the export (the backup); none: the List itself, through Microsoft Graph
      const source = upload ? listUpload() : listDirect(user.email);
      if (!source)
        throw new FinanceError(
          "The List cannot be read directly yet: it waits for IT's app registration (or for LIST_SOURCE=signin). Upload an export of it instead.",
        );
      const out = await saveListPull(
        await source.rows(upload),
        { source: source.name, fileName: upload?.name },
        user.email,
      );
      const unplaced = out.unplaced
        ? ` ${out.unplaced} could not be placed: the JDA column does not say JDA 1, JDA 2 or JDA 3.`
        : "";
      const { added } = await syncListToTracker(user.email);
      const taken = added.length ? ` ${added.length} taken into the tracker.` : "";
      return `Read ${out.total} invoice${out.total === 1 ? "" : "s"} from the ${upload ? "file" : "List"}.${unplaced}${taken}${changed(out.changes)}`;
    },
    "/list",
    "/invoices",
  );
}

// What a reading changed, in words.
const changed = (c: ListChanges): string =>
  c.first
    ? ""
    : c.added || c.changed || c.removed
      ? ` Since the last reading: ${c.added} new, ${c.changed} changed, ${c.removed} gone.`
      : " Nothing changed since the last reading.";

// Refresh, on the table: read the List where it lives now, whatever the last reading's age.
export async function refreshList(): Promise<ActionResult> {
  return act(async (user) => {
    const source = listDirect(user.email);
    if (!source)
      throw new FinanceError(
        "Refreshing reads the Microsoft List directly, which waits for IT's app registration (or for LIST_SOURCE=signin). Until then, upload a new export of the List above.",
      );
    const out = await refreshListPull(source, user.email, { force: true });
    if (out.problem) throw new FinanceError(`The List could not be read just now: ${out.problem}`, 502);
    return `Refreshed from the Microsoft List.${out.changes ? changed(out.changes) : ""}`;
  }, "/list");
}

export async function sendRequest(jdaId: string, _prev: ActionResult, form: FormData): Promise<ActionResult> {
  return act(
    async (user) => {
      const out = await requestApproval(
        {
          jdaId,
          keys: form.getAll("key").map(String),
          to: text(form, "to"),
          cc: text(form, "cc"),
          leadName: text(form, "leadName"),
          senderName: text(form, "senderName"),
          senderTitle: text(form, "senderTitle"),
        },
        user,
        mayMove(user.email),
      );
      const n = `${out.included} invoice${out.included === 1 ? "" : "s"}`;
      const left = [...out.skipped, ...out.refused];
      const leftOut = left.length ? ` Left out: ${left.map((s) => `${s.invoiceNo} (${s.why})`).join("; ")}.` : "";
      if (out.delivered) return `Sent to the Project Lead: ${n}, now Pending Lead approval.${leftOut}`;
      const why = out.problem ? ` It could not be sent from here (${out.problem})` : "";
      return `The email for ${n} is written.${why} Download it under "Approval requests" below, send it from Outlook, then choose "Mark as sent".${leftOut}`;
    },
    "/list",
    "/invoices",
    "/audit",
  );
}

export async function markSent(emailId: string): Promise<ActionResult> {
  return act(
    async (user) => {
      const out = await markEmailSent(emailId, user.email, mayMove(user.email));
      const refused = out.refused.length
        ? ` Not marked: ${out.refused.map((s) => `${s.invoiceNo} (${s.why})`).join("; ")}.`
        : "";
      return `Marked as sent. ${out.moved} invoice${out.moved === 1 ? " is" : "s are"} now Pending Lead approval.${refused}`;
    },
    "/list",
    "/invoices",
  );
}

// Delete this week's List file (owner, 2026-11-19). Invoices already in the tracker and requests already
// written stay.
export async function deleteListFile(): Promise<ActionResult> {
  return act(async (user) => {
    const gone = await clearListPull(user.email);
    return gone
      ? "The List file has been deleted. Invoices already in the tracker and approval requests already written are kept."
      : "There was no List file to delete.";
  }, "/list");
}

// Verify, on the Incomplete tab (owner, 2026-12-08): the invoice with what was filled in. Complete: it goes into
// the tracker, and the page opens the Ready tab. Not: what is still missing, and nothing is saved.
const FIX_FIELDS = [
  "invoiceNo",
  "partner",
  "project",
  "invoiceDate",
  "amount",
  "amountWithTax",
  "currency",
  "description",
  "proofs",
] as const;
export async function verifyListInvoice(
  jdaId: string,
  key: string,
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  return act(
    async (user) => {
      const fix: ListFix = Object.fromEntries(
        FIX_FIELDS.filter((k) => form.has(k)).map((k) => [k, String(form.get(k) ?? "")]),
      );
      const inv = await verifyListItem({ jdaId, key, fix }, user.email);
      return `${inv.invoiceNo} is complete and now in the tracker.`;
    },
    "/list",
    "/invoices",
    "/audit",
  );
}
