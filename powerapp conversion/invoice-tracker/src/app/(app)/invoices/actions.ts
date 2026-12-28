"use server";
import { act, text, type ActionResult } from "@/lib/actions";
import { createRecord, removeRecord, restoreRecord, updateRecord } from "@/lib/data/records";
import { moveStage } from "@/lib/data/stages";
import { confirmPaid } from "@/lib/data/cji3";
import { mayHandleCji3, mayMove } from "@/lib/auth/roles";
import { FinanceError } from "@/lib/data/base";
import type { RecordInput } from "@/lib/finance/core";

// Invoices: create, edit, the approval steps, delete and restore, and confirming a payment by hand.
const FIELDS = [
  "jdaId",
  "projectId",
  "partner",
  "vendor",
  "invoiceNo",
  "documentDate",
  "dueDate",
  "month",
  "currency",
  "amount",
  "rate",
  "rateDate",
  "taxRate",
  "description",
  "remarks",
  "fileUrl",
];
const inputOf = (form: FormData): RecordInput =>
  Object.fromEntries(
    FIELDS.filter((k) => form.has(k))
      .map((k) => [k, text(form, k)])
      .filter(([k, v]) => v !== "" || !["rate", "rateDate", "taxRate", "month"].includes(k)),
  );

export async function saveInvoice(
  id: string,
  expectedUpdatedAt: string,
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  return act(
    async (user) => {
      if (!id) {
        const saved = await createRecord("entry", inputOf(form), user.email);
        return `Invoice ${saved.invoiceNo} saved, Pending.`;
      }
      await updateRecord("entry", id, inputOf(form), user.email, { expectedUpdatedAt });
      return "Saved.";
    },
    "/invoices",
    `/invoices/${id}`,
    "/payments",
    "/",
  );
}

export async function moveInvoice(id: string, to: string, note: string): Promise<ActionResult> {
  return act(
    async (user) => {
      const out = await moveStage([id], to, { note, may: mayMove(user.email) }, user.email);
      if (out.refused.length) throw new FinanceError(out.refused[0].why);
      const inv = out.changed[0];
      return inv.status === "paid" ? "Approved, and Paid at once by the CJI3 line that was waiting." : "Done.";
    },
    "/invoices",
    `/invoices/${id}`,
    "/",
  );
}

export async function deleteInvoice(id: string, restore: boolean): Promise<ActionResult> {
  return act(
    async (user) => {
      if (restore) await restoreRecord("entry", id, user.email);
      else await removeRecord("entry", id, user.email);
      return restore ? "Restored." : "Deleted. It can be restored from the deleted list.";
    },
    "/invoices",
    `/invoices/${id}`,
    "/",
  );
}

export async function confirmInvoicePaid(id: string, note: string): Promise<ActionResult> {
  return act(
    async (user) => {
      const no = mayHandleCji3(user.email);
      if (no) throw new FinanceError(no);
      const inv = await confirmPaid(id, note, user.email);
      return inv.status === "paid" ? "Confirmed: the invoice is Paid by these CJI3 lines." : "Confirmed.";
    },
    `/invoices/${id}`,
    "/invoices",
    "/cji3",
    "/",
  );
}

// Several invoices at once, from the invoice list (owner, 2026-12-08: "approval is going to take forever… choose
// multiple at once and bulk approve or reject"). Each is moved on its own; one that cannot be is named, with why.
export async function moveInvoices(ids: string[], to: string, note: string): Promise<ActionResult> {
  return act(
    async (user) => {
      if (!ids.length) throw new FinanceError("Please choose at least one invoice.");
      if (ids.length > 100) throw new FinanceError("At most 100 invoices at a time.");
      if (to !== "to_be_paid" && to !== "rejected") throw new FinanceError("Only Approve or Reject, here.");
      const out = await moveStage(ids, to, { note, may: mayMove(user.email) }, user.email);
      const done = to === "to_be_paid" ? "Approved" : "Rejected";
      const paid = out.changed.filter((i) => i.status === "paid").length;
      const left = out.refused.map((r) => `${r.ref}: ${r.why}`);
      if (!out.changed.length) throw new FinanceError(`None could be ${done.toLowerCase()}.`, 400, left);
      return [
        `${done} ${out.changed.length} invoice${out.changed.length === 1 ? "" : "s"}.`,
        paid ? `${paid} paid at once by CJI3 lines that were waiting.` : "",
        left.length ? `Not moved: ${left.join("; ")}.` : "",
      ]
        .filter(Boolean)
        .join(" ");
    },
    "/invoices",
    "/payments",
    "/cji3",
    "/",
  );
}
