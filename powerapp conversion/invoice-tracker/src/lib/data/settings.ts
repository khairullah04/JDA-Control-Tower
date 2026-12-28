import "server-only";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/finance/core";
import { fromBps, toBps } from "@/lib/finance/money";
import type { DateOrder } from "@/lib/finance/sheets";
import { audit, COLL, FinanceError, now, ref, transact } from "./base";
import { withTimeLimit } from "./time-limit";

// The register's settings: the tax rate for new records, and what is known about each CJI3 file group
// (the order its dates are written in, once a file has proved it).
export type RegisterSettings = Settings & { cji3DateOrder: Partial<Record<string, DateOrder>>; updatedAt?: string };
const DOC = "register";

export async function getSettings(): Promise<RegisterSettings> {
  const snap = await withTimeLimit(ref(COLL.settings, DOC).get());
  return { ...DEFAULT_SETTINGS, cji3DateOrder: {}, ...(snap.data() as Partial<RegisterSettings> | undefined) };
}

// A new tax rate applies to records entered from now on; records already entered keep theirs.
export async function setTaxRate(percent: string, actor: string): Promise<RegisterSettings> {
  const bps = toBps(percent);
  if (bps === null) throw new FinanceError("Tax rate must be a percentage between 0 and 100.");
  return transact(async (tx) => {
    const snap = await tx.get(ref(COLL.settings, DOC));
    const before = {
      ...DEFAULT_SETTINGS,
      cji3DateOrder: {},
      ...(snap.data() as Partial<RegisterSettings> | undefined),
    };
    const next = { ...before, taxRateBps: bps, updatedAt: now() };
    tx.set(ref(COLL.settings, DOC), next);
    audit(tx, {
      by: actor,
      kind: "settings",
      entityId: DOC,
      ref: "Settings",
      jdaId: "",
      projectId: "",
      action: "edit",
      changes: [{ field: "Tax rate", old: fromBps(before.taxRateBps) + "%", new: fromBps(bps) + "%" }],
    });
    return next;
  });
}
