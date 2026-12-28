"use server";
import { act, text, type ActionResult } from "@/lib/actions";
import { createRecords, removeRecord, restoreRecord, updateRecord } from "@/lib/data/records";
import { spreadOverMonths, type RecordInput } from "@/lib/finance/core";
import { FinanceError } from "@/lib/data/base";

// Sanctioned amounts (the plan): one month, or a run of months (each month the amount, or the total split
// evenly to the sen). All months are checked before any is saved.
const inputOf = (form: FormData) =>
  Object.fromEntries(
    ["jdaId", "projectId", "partner", "month", "currency", "amount", "rate", "taxRate", "mvp", "description", "remarks"]
      .map((k) => [k, text(form, k)])
      .filter(([k, v]) => v !== "" || !["rate", "taxRate"].includes(k)),
  ) as RecordInput & { month: string };

export async function addSanctioned(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return act(
    async (user) => {
      const input = inputOf(form);
      const months = spreadOverMonths(input, text(form, "toMonth"), text(form, "split") === "total");
      if (text(form, "toMonth") && months.length < 2)
        throw new FinanceError("The last month must be after the first, and at most 60 months on.");
      await createRecords("sanctioned", months, user.email); // all months, or none
      return months.length > 1 ? `Saved for ${months.length} months.` : "Saved.";
    },
    "/sanctioned",
    "/payments",
    "/",
  );
}

// One month's amount, edited. Refused if someone else saved it since the page was opened.
export async function saveSanctioned(
  id: string,
  expectedUpdatedAt: string,
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  return act(
    async (user) => {
      await updateRecord("sanctioned", id, inputOf(form), user.email, { expectedUpdatedAt });
      return "Saved.";
    },
    "/sanctioned",
    `/sanctioned/${id}`,
    "/payments",
    "/",
  );
}

export async function deleteSanctioned(id: string, restore: boolean): Promise<ActionResult> {
  return act(
    async (user) => {
      if (restore) await restoreRecord("sanctioned", id, user.email);
      else await removeRecord("sanctioned", id, user.email);
      return restore ? "Restored." : "Deleted.";
    },
    "/sanctioned",
    "/payments",
    "/",
  );
}
