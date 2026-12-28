"use server";
import { act, text, type ActionResult } from "@/lib/actions";
import { deleteImport, importCji3, linkLine, rematch } from "@/lib/data/cji3";
import { mayHandleCji3 } from "@/lib/auth/roles";
import { FinanceError } from "@/lib/data/base";
import { readSheets } from "@/lib/files/workbooks";
import { requireUser } from "@/lib/auth/session";
import { GROUPS, type GroupId } from "@/lib/finance/cji3";

// CJI3: upload a file (preview first, then import), match a line by hand or undo it, Match again.
export type UploadResult = ActionResult & {
  preview?: {
    read: number;
    added: number;
    skipped: number;
    updated: number;
    repeats: number;
    malformed: { line: number; why: string }[];
  };
};

export async function uploadCji3(_prev: UploadResult, form: FormData): Promise<UploadResult> {
  const user = await requireUser();
  const file = form.get("file");
  const group = text(form, "group");
  const dryRun = text(form, "mode") !== "import";
  let preview: UploadResult["preview"];
  const result = await act(
    async () => {
      if (!dryRun) {
        const no = mayHandleCji3(user.email);
        if (no) throw new FinanceError(no);
      }
      if (!(file instanceof File) || !file.size)
        throw new FinanceError("Please select the CJI3 file (Markdown .md, .xlsx or .csv).");
      const sheets = await readSheets(file.name, Buffer.from(await file.arrayBuffer()));
      const out = await importCji3({ group, fileName: file.name, sheets }, user.email, { dryRun });
      preview = {
        read: out.read,
        added: out.added,
        skipped: out.skipped,
        updated: out.updated,
        repeats: out.repeats,
        malformed: out.malformed,
      };
      const label = GROUPS[group as GroupId]?.label ?? group;
      if (dryRun) return `Preview of ${file.name} (${label}): nothing has been saved yet.`;
      const m = out.match;
      const repeats = out.repeats
        ? ` Note: ${out.repeats} line${out.repeats === 1 ? " is" : "s are"} identical to lines uploaded before. These are kept as new payments (each file holds only new payments). If this file repeats payments already uploaded, please delete this upload.`
        : "";
      return `Uploaded into ${label} and matched: ${out.added} new payment line${out.added === 1 ? "" : "s"}. Matching, including lines waiting from earlier uploads: ${m.paid ?? 0} paid; ${m.part_paid ?? 0} part paid; ${m.amount_differs ?? 0} with an amount to check; ${m.vendor_differs ?? 0} with a vendor to check; ${m.not_approved ?? 0} waiting for approval; ${m.incomplete ?? 0} waiting for the invoice to be completed; ${(m.none ?? 0) + (m.ambiguous ?? 0)} to match by hand.${repeats}`;
    },
    "/cji3",
    "/invoices",
    "/payments",
    "/",
  );
  return { ...result, preview };
}

export async function matchLine(lineId: string, invoiceId: string): Promise<ActionResult> {
  return act(
    async (user) => {
      const no = mayHandleCji3(user.email);
      if (no) throw new FinanceError(no);
      await linkLine(lineId, invoiceId, user.email);
      return invoiceId ? "Matched." : "Match undone.";
    },
    "/cji3",
    "/invoices",
    "/payments",
    "/",
  );
}

export async function matchAgain(group: string): Promise<ActionResult> {
  return act(
    async (user) => {
      const no = mayHandleCji3(user.email);
      if (no) throw new FinanceError(no);
      const m = await rematch(group, user.email);
      return `Matched again: ${m.paid ?? 0} paid, ${m.not_approved ?? 0} waiting for approval, ${(m.none ?? 0) + (m.ambiguous ?? 0)} still to match.`;
    },
    "/cji3",
    "/invoices",
    "/payments",
    "/",
  );
}

// Delete one upload (owner, 2026-11-19): the lines it added are taken out and the invoices they paid are
// settled again (data/cji3.ts, deleteImport).
export async function deleteUpload(importId: string): Promise<ActionResult> {
  return act(
    async (user) => {
      const no = mayHandleCji3(user.email);
      if (no) throw new FinanceError(no);
      const out = await deleteImport(importId, user.email);
      const unpaid = out.unpaid.length
        ? ` ${out.unpaid.length === 1 ? "This invoice is" : "These invoices are"} no longer Paid: ${out.unpaid.join(", ")}.`
        : "";
      return `The upload has been deleted: ${out.removed} line${out.removed === 1 ? "" : "s"} removed.${unpaid}`;
    },
    "/cji3",
    "/invoices",
    "/payments",
    "/audit",
  );
}
