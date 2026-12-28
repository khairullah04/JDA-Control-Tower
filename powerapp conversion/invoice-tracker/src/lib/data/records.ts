import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { JDAS } from "@/lib/jdas";
import { build, changes, invoiceKey, refOf, type FinanceRecord, type Kind, type RecordInput } from "@/lib/finance/core";
import { applyMove, stageOf, type Stage } from "@/lib/finance/workflow";
import { audit, COLL, FinanceError, hashId, now, ref, transact } from "./base";
import { getSettings } from "./settings";
import { readForSettling, recordMove, settle, writeSettlement } from "./payments";
import { withTimeLimit } from "./time-limit";
import { matchAfterInvoiceChange } from "./cji3";

// Invoices ('entry') and sanctioned amounts ('sanctioned'): created, edited, deleted and restored by the
// server only, each change one transaction with its audit line.
//
// What a person can never set: the status and stage (they follow the approval steps and CJI3), and the
// paid figures (they come from CJI3). The JDA and project names come from the database, not from what the
// browser sent.

export type StoredRecord = FinanceRecord & {
  id: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};
const collOf = (kind: Kind) => (kind === "entry" ? COLL.invoices : COLL.sanctioned);
const NOT_BY_HAND = [
  "id",
  "status",
  "stage",
  "stageAt",
  "stageBy",
  "route",
  "paidFrom",
  "paidBy",
  "paidMinor",
  "paidMonth",
  "paidConfirmed",
  "partPaidMinor",
  "paidByMonth",
  "archivedAt",
  "deletedAt",
  "createdAt",
  "createdBy",
  "updatedAt",
  "updatedBy",
  "missing",
  "jdaName",
  "projectCode",
];
const clean = (input: RecordInput): RecordInput =>
  Object.fromEntries(Object.entries(input).filter(([k]) => !NOT_BY_HAND.includes(k)));
// The money of a Paid invoice is what CJI3 paid against: it cannot change while it is Paid (reviews ACC-11).
const MONEY = [
  "netMinor",
  "currency",
  "rate",
  "taxRateBps",
  "netMyrMinor",
  "taxMyrMinor",
  "grossMyrMinor",
  "grossMinor",
  "month",
  "jdaId",
  "projectId",
] as const;

// One live invoice per JDA + invoice number + project. A key document makes it impossible for two saves at
// the same moment to both pass the check.
const keyRef = (r: Pick<FinanceRecord, "jdaId" | "projectId" | "invoiceNo">) =>
  r.invoiceNo && r.projectId ? ref(COLL.invoiceKeys, hashId(invoiceKey(r))) : null;
async function claimKey(tx: Transaction, r: FinanceRecord, id: string) {
  const k = keyRef(r);
  if (!k) return;
  const held = await tx.get(k);
  if (held.exists && held.get("invoiceId") !== id)
    throw new FinanceError(`Invoice ${r.invoiceNo} is already entered for ${r.jdaName} project ${r.projectCode}.`, 409);
  return () => tx.set(k, { invoiceId: id });
}

// The JDA and project named in the input, from the database.
async function place(tx: Transaction, input: RecordInput, prev?: FinanceRecord) {
  const jdaId = String(input.jdaId ?? prev?.jdaId ?? "");
  const projectId = String(input.projectId ?? prev?.projectId ?? "");
  const jda = JDAS.find((j) => j.id === jdaId);
  const project = projectId ? await tx.get(ref(COLL.projects, projectId)) : null;
  if (project && (!project.exists || project.get("jdaId") !== jdaId))
    throw new FinanceError(`That project is not one of ${jda?.name ?? "this JDA"}'s.`);
  return {
    jdaId: jda ? jdaId : "",
    jdaName: jda?.name ?? "",
    projectId: project ? projectId : "",
    projectCode: project?.get("name") ?? "",
  };
}

export async function createRecord(kind: Kind, input: RecordInput, actor: string): Promise<StoredRecord> {
  return (await createRecords(kind, [input], actor))[0];
}
// After invoices change, their waiting CJI3 lines are matched again (cji3.ts). The invoice as it is then.
async function rematched<T extends StoredRecord | StoredRecord[]>(kind: Kind, saved: T, actor: string): Promise<T> {
  if (kind !== "entry") return saved;
  const list = Array.isArray(saved) ? saved : [saved];
  await matchAfterInvoiceChange([...new Set(list.map((r) => r.jdaId))], actor);
  if (Array.isArray(saved)) return saved;
  return ((await getRecord("entry", (saved as StoredRecord).id)) ?? saved) as T;
}

// Several records in one transaction: all of them are saved, or none (a sanctioned amount spread over
// months must not be half saved). At most 100 at a time.
// `own`: for records that come from somewhere with an identity of its own (the Microsoft List). `id` is
// the document id to use, so the same thing arriving twice at the same moment cannot become two records
// (the second is refused); `extra` is kept on the record as it is (where it came from, its proof links).
export type OwnRecord = { id: string; extra?: Record<string, unknown> };
export async function createRecords(
  kind: Kind,
  inputs: RecordInput[],
  actor: string,
  own?: OwnRecord[],
): Promise<StoredRecord[]> {
  if (inputs.length > 100) throw new FinanceError("At most 100 records at a time.");
  const settings = await getSettings();
  const ids = inputs.map((_, i) => own?.[i]?.id ?? db().collection(collOf(kind)).doc().id);
  const saved = await transact(async (tx) => {
    const at = now();
    const ready: { stored: StoredRecord; writeKey?: () => void }[] = [];
    const seen = new Set<string>();
    for (const [i, input] of inputs.entries()) {
      // every read first (Firestore wants a transaction's reads before its writes)
      if (own?.[i] && (await tx.get(ref(collOf(kind), ids[i]))).exists)
        throw new FinanceError("That record is already in. Please reload the page.", 409);
      const where = await place(tx, input);
      const { record, errors } = build(
        kind,
        { ...clean(input), ...where, draft: kind === "entry" && input.draft === true },
        null,
        settings,
      );
      const label = inputs.length > 1 ? `Record ${i + 1} (${record.month || "no month"}): ` : "";
      if (errors.length) throw new FinanceError(`${label}${refOf(kind, record)} cannot be saved.`, 400, errors);
      const key = kind === "entry" ? keyRef(record)?.path : undefined;
      if (key && seen.has(key)) throw new FinanceError(`${label}Invoice ${record.invoiceNo} appears twice.`, 409);
      if (key) seen.add(key);
      const writeKey = kind === "entry" ? await claimKey(tx, record, ids[i]) : undefined;
      const stored = {
        ...own?.[i]?.extra,
        ...record,
        ...(kind === "entry" && { status: "pending" as const, stage: "received" }),
        id: ids[i],
        createdAt: at,
        createdBy: actor,
        updatedAt: at,
        updatedBy: actor,
      } as StoredRecord;
      ready.push({ stored, writeKey });
    }
    for (const { stored, writeKey } of ready) {
      writeKey?.();
      tx.set(ref(collOf(kind), stored.id), stored);
      audit(tx, {
        by: actor,
        kind,
        entityId: stored.id,
        ref: refOf(kind, stored),
        jdaId: stored.jdaId,
        projectId: stored.projectId,
        action: "create",
        changes: changes(kind, null, stored),
      });
    }
    return ready.map((r) => r.stored);
  });
  return rematched(kind, saved, actor);
}

// `expectedUpdatedAt`: when the person opened the record. If someone else saved it since, the save is
// refused rather than overwriting their change.
export async function updateRecord(
  kind: Kind,
  id: string,
  input: RecordInput,
  actor: string,
  { expectedUpdatedAt }: { expectedUpdatedAt?: string } = {},
): Promise<StoredRecord> {
  const settings = await getSettings();
  const saved = await transact(async (tx) => {
    const snap = await tx.get(ref(collOf(kind), id));
    const prev = snap.data() as StoredRecord | undefined;
    if (!prev || prev.deletedAt) throw new FinanceError("That record no longer exists.", 404);
    if (expectedUpdatedAt && prev.updatedAt !== expectedUpdatedAt)
      throw new FinanceError(
        `Someone else changed ${refOf(kind, prev)} since you opened it. Reload it, then make your change again.`,
        409,
      );
    const where = await place(tx, input, prev);
    const linked = kind === "entry" ? (await readForSettling(tx, id)).lines : [];
    const draft = kind === "entry" && (input.draft === true || !!prev.missing?.length);
    const { record, errors } = build(kind, { ...clean(input), ...where, draft }, prev, settings);
    if (errors.length) throw new FinanceError(`${refOf(kind, prev)} cannot be saved.`, 400, errors);
    if (kind === "entry" && stageOf(prev) === "paid" && MONEY.some((k) => record[k] !== prev[k]))
      throw new FinanceError(
        `${refOf(kind, prev)} is Paid: its amounts, month and project are what CJI3 paid against and cannot be changed. Undo the CJI3 match first.`,
        409,
      );
    const next = { ...prev, ...record, status: prev.status, id, updatedAt: now(), updatedBy: actor } as StoredRecord;
    const diff = changes(kind, prev, next);
    if (!diff.length) return prev;
    // An approved invoice that is edited goes back to Pending, to be approved again as it now is (owner,
    // 2026-12-07: "yes"). A Paid one cannot have its money changed (above), so it stays Paid.
    const was = stageOf(prev);
    const reapprove = kind === "entry" && (["to_be_paid", "sent_to_pd"] as Stage[]).includes(was);
    if (reapprove) Object.assign(next, applyMove(next, "pending_lead", { at: next.updatedAt, by: actor }));
    if (kind === "entry") {
      const before = keyRef(prev);
      const after = keyRef(next);
      if (before?.path !== after?.path) {
        const writeKey = await claimKey(tx, next, id);
        if (before) tx.delete(before);
        writeKey?.();
      }
    }
    tx.set(ref(collOf(kind), id), next);
    audit(tx, {
      by: actor,
      kind,
      entityId: id,
      ref: refOf(kind, next),
      jdaId: next.jdaId,
      projectId: next.projectId,
      action: "edit",
      changes: diff,
    });
    if (reapprove)
      recordMove(tx, next, was, "pending_lead", "Edited after approval: please approve it again", actor, false);
    if (kind !== "entry") return next;
    // an edit can complete an invoice whose CJI3 lines were waiting for it (a project, a month): settle it
    const s = settle(next, linked, actor);
    writeSettlement(tx, s, actor, "Completed: its CJI3 lines pay it");
    return (s.invoice as StoredRecord | null) ?? next;
  });
  return rematched(kind, saved, actor);
}

// A delete only marks the record, so it can be restored; it stops counting at once.
export async function removeRecord(kind: Kind, id: string, actor: string): Promise<StoredRecord> {
  const saved = await transact(async (tx) => {
    const prev = (await tx.get(ref(collOf(kind), id))).data() as StoredRecord | undefined;
    if (!prev) throw new FinanceError("That record no longer exists.", 404);
    if (prev.deletedAt) return prev;
    const linked = kind === "entry" ? (await readForSettling(tx, id)).lines : [];
    if (kind === "entry" && stageOf(prev) === "paid")
      throw new FinanceError(`${refOf(kind, prev)} is Paid by a CJI3 line. Please undo the match first.`, 409);
    const next = { ...prev, deletedAt: now(), updatedAt: now(), updatedBy: actor };
    const key = kind === "entry" ? keyRef(prev) : null;
    if (key) tx.delete(key);
    tx.set(ref(collOf(kind), id), next);
    audit(tx, {
      by: actor,
      kind,
      entityId: id,
      ref: refOf(kind, prev),
      jdaId: prev.jdaId,
      projectId: prev.projectId,
      action: "delete",
      changes: [],
    });
    // its CJI3 lines are let go, so another invoice (a corrected one) can take them (reviews, 2026-12-02)
    if (linked.length) writeSettlement(tx, settle(next, linked, actor), actor, "Invoice deleted: its lines let go");
    return next;
  });
  return rematched(kind, saved, actor);
}

export async function restoreRecord(kind: Kind, id: string, actor: string): Promise<StoredRecord> {
  const saved = await transact(async (tx) => {
    const prev = (await tx.get(ref(collOf(kind), id))).data() as StoredRecord | undefined;
    if (!prev) throw new FinanceError("That record no longer exists.", 404);
    if (!prev.deletedAt) return prev;
    const next = { ...prev, deletedAt: null, updatedAt: now(), updatedBy: actor };
    const writeKey = kind === "entry" ? await claimKey(tx, next, id) : undefined;
    writeKey?.();
    tx.set(ref(collOf(kind), id), next);
    audit(tx, {
      by: actor,
      kind,
      entityId: id,
      ref: refOf(kind, prev),
      jdaId: prev.jdaId,
      projectId: prev.projectId,
      action: "restore",
      changes: [],
    });
    return next;
  });
  return rematched(kind, saved, actor);
}

export async function getRecord(kind: Kind, id: string): Promise<StoredRecord | null> {
  const snap = await withTimeLimit(ref(collOf(kind), id).get());
  return (snap.data() as StoredRecord | undefined) ?? null;
}
export async function listRecords(
  kind: Kind,
  { jdaId, deleted = false }: { jdaId?: string; deleted?: boolean } = {},
): Promise<StoredRecord[]> {
  const query = jdaId ? db().collection(collOf(kind)).where("jdaId", "==", jdaId) : db().collection(collOf(kind));
  const snap = await withTimeLimit(query.get());
  return snap.docs.map((d) => d.data() as StoredRecord).filter((r) => !!r.deletedAt === deleted);
}
