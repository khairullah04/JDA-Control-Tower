import "server-only";
import { db } from "@/lib/firebase/admin";
import {
  candidatesFor,
  GROUPS,
  lineId,
  LABEL,
  planCji3,
  readCji3,
  type Cji3Line,
  type GroupId,
  type MatchState,
} from "@/lib/finance/cji3";
import { isMonth } from "@/lib/finance/core";
import { isApproved, stageOf } from "@/lib/finance/workflow";
import type { Sheet } from "@/lib/finance/sheets";
import { audit, COLL, FinanceError, hashId, newId, now, ref, transact } from "./base";
import { readForSettling, settle, writeSettlement, type StoredLine } from "./payments";
import type { StoredRecord } from "./records";
import { getSettings } from "./settings";
import { withTimeLimit } from "./time-limit";
import { JDAS } from "@/lib/jdas";

// CJI3 uploads and matching. An upload is recorded first (running) and finished last (done, or failed with
// why), so a failure part-way is never silent. Each export holds only new payments (owner, 2026-11-20),
// so every line of a new file is stored as a new line; the same file twice is refused (its fingerprint).

export type ImportSummary = {
  importId: string;
  dryRun: boolean;
  read: number;
  added: number;
  skipped: number;
  updated: number;
  /** Lines identical to lines already uploaded: kept as new payments, but worth a look. */
  repeats: number;
  malformed: { line: number; why: string }[];
  match: Partial<Record<MatchState, number>>;
};

const isGroup = (g: string): g is GroupId => g in GROUPS;
const CHUNK = 200; // lines per transaction (well under Firestore's 500 writes)
const chunks = <T>(list: T[]) =>
  Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

// The lines still waiting for their invoice: not linked yet (unless a person took them off by hand), or linked to
// an invoice that was not yet approved or complete. These are matched again by themselves (owner, 2026-12-07).
export const waiting = (l: StoredLine): boolean =>
  (!l.invoiceId && !l.unmatchedBy) || l.matchState === "incomplete" || l.matchState === "not_approved";

export async function listLines(group: string): Promise<StoredLine[]> {
  const snap = await withTimeLimit(db().collection(COLL.cji3Lines).where("group", "==", group).get());
  return snap.docs
    .map((d) => d.data() as StoredLine)
    .sort((a, b) => b.postingDate.localeCompare(a.postingDate) || a.lineKey.localeCompare(b.lineKey));
}
// The lines matched to one invoice, oldest first.
export async function linesOfInvoice(invoiceId: string): Promise<StoredLine[]> {
  const snap = await withTimeLimit(db().collection(COLL.cji3Lines).where("invoiceId", "==", invoiceId).get());
  return snap.docs.map((d) => d.data() as StoredLine).sort((a, b) => a.postingDate.localeCompare(b.postingDate));
}
/** One upload, as logged: running until it finishes, then done or failed (with why). */
export type ImportRecord = {
  id: string;
  group: string;
  fileName: string;
  by: string;
  at: string;
  status: "running" | "done" | "failed" | "deleted";
  finishedAt?: string;
  error?: string;
  deletedAt?: string;
  deletedBy?: string;
  removed?: number; // lines taken out when the upload was deleted
  read: number;
  added: number;
  skipped: number;
  updated: number;
  malformed: number;
  fingerprint?: string; // the file's lines, hashed: the same file is never uploaded twice
};
export async function listImports(group: string): Promise<ImportRecord[]> {
  const snap = await withTimeLimit(db().collection(COLL.cji3Imports).where("group", "==", group).get());
  return snap.docs.map((d) => d.data() as ImportRecord).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export async function importCji3(
  { group, fileName, sheets }: { group: string; fileName: string; sheets: Sheet[] },
  actor: string,
  { dryRun = false } = {},
): Promise<ImportSummary> {
  if (!isGroup(group)) throw new FinanceError("Please select which file this is: JDA 1 + JDA 2, or JDA 3.");
  const settings = await getSettings();
  const known = settings.cji3DateOrder[group];
  const read = readCji3(sheets, { order: known });
  if (read.missing.length)
    throw new FinanceError(`This is not a CJI3 file, or it lacks columns: ${read.missing.join(", ")}.`);
  if (read.dateConflict) throw new FinanceError(read.dateConflict);
  const fingerprint = hashId(read.lines.map((l) => l.lineKey).join("\n"));
  const earlier = await listImports(group);
  // an earlier try of this same file that failed part-way (or was cut off): its lines are taken out first,
  // so trying again never stores them twice
  if (!dryRun)
    for (const i of earlier.filter(
      (i) =>
        i.fingerprint === fingerprint &&
        (i.status === "failed" || (i.status === "running" && Date.now() - Date.parse(i.at) > 15 * 60_000)),
    ))
      await deleteImport(i.id, actor, { retry: true });
  const stored = await listLines(group);
  // Each CJI3 export holds only the NEW payments since the last one (owner, 2026-11-20). So every line of
  // a new file is a new payment, even one identical to a line uploaded before (a second payment of the same
  // amount on the same day is real): its occurrence counts on from the ones already stored. The same file
  // twice is refused; lines identical to earlier ones are counted, for a warning.
  const again = earlier.find((i) => i.fingerprint === fingerprint && i.status === "done");
  if (again)
    throw new FinanceError(
      `This file was already uploaded on ${again.at.slice(0, 10)} (${again.fileName}). Each CJI3 file should hold only the new payments since the last one. If this upload is intended, please delete the earlier upload first.`,
    );
  const before = new Map<string, number>();
  for (const l of stored) before.set(l.key, (before.get(l.key) ?? 0) + 1);
  const incoming = read.lines.map((l) => {
    const occurrence = (before.get(l.key) ?? 0) + l.occurrence;
    return { ...l, occurrence, lineKey: `${l.key}#${occurrence}` };
  });
  const repeats = read.lines.filter((l) => before.has(l.key)).length;
  const plan = planCji3(stored, incoming);
  const summary: ImportSummary = {
    importId: "",
    dryRun,
    read: read.lines.length,
    added: plan.add.length,
    skipped: plan.skip.length,
    updated: plan.update.length,
    repeats,
    malformed: read.malformed,
    match: {},
  };
  if (dryRun) return summary;

  const importId = newId(COLL.cji3Imports);
  summary.importId = importId;
  const importRef = ref(COLL.cji3Imports, importId);
  await importRef.set({
    id: importId,
    group,
    fileName: fileName.slice(0, 200),
    by: actor,
    at: now(),
    status: "running",
    fingerprint,
    ...counts(summary),
  });
  try {
    // the first file whose dates prove their order settles it for the group, for every later file
    if (!known && read.dates.proven)
      await transact(async (tx) => {
        const s = ref(COLL.settings, "register");
        const cur = (await tx.get(s)).data() ?? {};
        tx.set(s, { ...cur, cji3DateOrder: { ...(cur.cji3DateOrder ?? {}), [group]: read.dates.order } });
      });
    for (const part of chunks(plan.add)) await addLines(part, group, importId);
    const touched = new Set<string>();
    for (const part of chunks(plan.update)) for (const id of await updateLines(part, actor)) touched.add(id);
    // Matching on upload (owner, 2026-11-19: "when I upload the CJI3 I want it to automatch"): the new and
    // changed lines, and every line of this file group still waiting (no invoice yet, or its invoice was
    // not approved or not complete then), so nobody has to press Match again after an upload.
    const held = (await listLines(group)).filter(waiting).map((l) => l.id);
    summary.match = await matchLines(
      [...new Set([...plan.add.map((l) => lineId(l.lineKey)), ...touched, ...held])],
      actor,
    );
    await importRef.update({ status: "done", finishedAt: now(), ...counts(summary) });
    return summary;
  } catch (e) {
    await importRef.update({
      status: "failed",
      finishedAt: now(),
      error: e instanceof Error ? e.message.slice(0, 500) : "failed",
    });
    throw e;
  }
}
const counts = (s: ImportSummary) => ({
  read: s.read,
  added: s.added,
  skipped: s.skipped,
  updated: s.updated,
  malformed: s.malformed.length,
  match: s.match,
});

// New lines. A line that is somehow already there (an upload running twice at once) is left as it is.
async function addLines(lines: Cji3Line[], group: string, importId: string) {
  await transact(async (tx) => {
    const refs = lines.map((l) => ref(COLL.cji3Lines, lineId(l.lineKey)));
    const there = await tx.getAll(...refs);
    lines.forEach((l, i) => {
      if (there[i].exists) return;
      const line: StoredLine = {
        ...l,
        id: refs[i].id,
        group,
        importId,
        invoiceId: "",
        matchState: "none",
        matchedBy: "",
        candidateIds: [],
      };
      tx.set(refs[i], { ...line, createdAt: now() });
    });
  });
}

// Lines already in whose other columns changed: updated, each with an audit line. Returns the lines whose
// match may now come out differently (their amount changed), to settle again.
async function updateLines(updates: ReturnType<typeof planCji3>["update"], actor: string): Promise<string[]> {
  return transact(async (tx) => {
    const again: string[] = [];
    for (const u of updates) {
      const fields = Object.fromEntries(
        Object.entries(u.line).filter(
          ([k]) => !["line", "key", "occurrence", "lineKey"].includes(k) && LABEL[k] !== undefined,
        ),
      );
      tx.update(ref(COLL.cji3Lines, u.id), { ...fields, updatedAt: now() });
      audit(tx, {
        by: actor,
        kind: "cji3",
        entityId: u.id,
        ref: `CJI3 ${u.line.reference || u.line.wbs}`,
        jdaId: "",
        projectId: "",
        action: "edit",
        changes: u.changes,
      });
      again.push(u.id);
    }
    return again;
  });
}

// Matches lines to invoices: a line not yet linked is linked when exactly one invoice can be its payment
// (none or several: left for a person); then every invoice they touch is settled (payments.ts).
export async function matchLines(lineIds: string[], actor: string): Promise<Partial<Record<MatchState, number>>> {
  if (!lineIds.length) return {};
  const lines = (await withTimeLimit(db().getAll(...lineIds.map((id) => ref(COLL.cji3Lines, id)))))
    .map((d) => d.data() as StoredLine | undefined)
    .filter((l): l is StoredLine => !!l);
  const groups = [...new Set(lines.map((l) => l.group))];
  const invoices: StoredRecord[] = [];
  for (const g of groups) {
    const jdas = GROUPS[g as GroupId].jdas;
    const snap = await withTimeLimit(db().collection(COLL.invoices).where("jdaId", "in", jdas).get());
    invoices.push(...snap.docs.map((d) => d.data() as StoredRecord));
  }
  const byInvoice = new Map<string, string[]>(); // invoice -> its lines to link now
  const unmatched: { id: string; state: MatchState; candidateIds: string[] }[] = [];
  for (const l of lines) {
    if (l.invoiceId) {
      byInvoice.set(l.invoiceId, byInvoice.get(l.invoiceId) ?? []);
      continue;
    }
    const found = candidatesFor(
      l,
      invoices.filter((i) => !i.deletedAt),
    );
    if (found.length === 1) byInvoice.set(found[0].id, [...(byInvoice.get(found[0].id) ?? []), l.id]);
    else unmatched.push({ id: l.id, state: found.length ? "ambiguous" : "none", candidateIds: found.map((i) => i.id) });
  }
  for (const part of chunks(unmatched))
    await transact(async (tx) => {
      for (const u of part)
        tx.update(ref(COLL.cji3Lines, u.id), { matchState: u.state, candidateIds: u.candidateIds, updatedAt: now() });
    });
  for (const [invoiceId, link] of byInvoice)
    await transact(async (tx) => {
      const { invoice, lines: linked } = await readForSettling(tx, invoiceId);
      // an invoice whose only lines here are already linked to it (a re-upload changed one of them) has no
      // new lines to link: it is settled again with what it has (getAll refuses an empty list)
      const fresh = link.length
        ? (await tx.getAll(...link.map((id) => ref(COLL.cji3Lines, id)))).map((d) => d.data() as StoredLine)
        : [];
      const all = [
        ...linked,
        ...fresh.filter((f) => !linked.some((l) => l.id === f.id)).map((f) => ({ ...f, invoiceId, matchedBy: "auto" })),
      ];
      for (const f of fresh) tx.update(ref(COLL.cji3Lines, f.id), { invoiceId, matchedBy: "auto", candidateIds: [] });
      writeSettlement(
        tx,
        settle(invoice, all, actor),
        actor,
        `CJI3 line${all.length === 1 ? "" : "s"} ${all.map((l) => l.id).join(", ")}`,
      );
    });
  const after = await withTimeLimit(db().getAll(...lineIds.map((id) => ref(COLL.cji3Lines, id))));
  const out: Partial<Record<MatchState, number>> = {};
  for (const d of after) {
    const s = d.get("matchState") as MatchState | undefined;
    if (s) out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

// Deleting an upload (owner, 2026-11-19: the weekly files are replaced, so an upload can be deleted): the
// lines it ADDED are taken out, and every invoice they were matched to is settled again with the lines it
// has left, so an invoice they had made Paid goes back to Approved (or stays Paid, if its other lines still
// pay it). Changes it made to lines already there (updates) are not undone. The upload stays in the list,
// marked deleted, and the audit log has a line. Safe to repeat: lines already gone are skipped.
export async function deleteImport(
  importId: string,
  actor: string,
  { retry = false } = {},
): Promise<{ removed: number; unpaid: string[] }> {
  const record = (await withTimeLimit(ref(COLL.cji3Imports, importId).get())).data() as ImportRecord | undefined;
  if (!record) throw new FinanceError("That upload no longer exists. Please reload the page.", 404);
  if (record.status === "running" && !retry)
    throw new FinanceError("That upload is still running. Please wait for it to finish, then delete it.");
  const snap = await withTimeLimit(db().collection(COLL.cji3Lines).where("importId", "==", importId).get());
  const lines = snap.docs.map((d) => d.data() as StoredLine);
  const byInvoice = new Map<string, string[]>();
  const loose: string[] = [];
  for (const l of lines) {
    if (l.invoiceId) byInvoice.set(l.invoiceId, [...(byInvoice.get(l.invoiceId) ?? []), l.id]);
    else loose.push(l.id);
  }
  const unpaid: string[] = [];
  // each invoice in its own transaction: its lines leave, and it is settled with the ones that stay
  for (const [invoiceId, gone] of byInvoice)
    await transact(async (tx) => {
      const { invoice, lines: linked } = await readForSettling(tx, invoiceId);
      const rest = linked.filter((l) => !gone.includes(l.id));
      const wasPaid = invoice ? stageOf(invoice) === "paid" : false;
      const s = settle(invoice, rest, actor);
      writeSettlement(tx, s, actor, `CJI3 upload "${record.fileName}" deleted`);
      if (wasPaid && s.move && invoice?.invoiceNo) unpaid.push(String(invoice.invoiceNo));
      for (const id of gone) tx.delete(ref(COLL.cji3Lines, id));
    });
  for (const part of chunks(loose))
    await transact(async (tx) => {
      for (const id of part) tx.delete(ref(COLL.cji3Lines, id));
    });
  await transact(async (tx) => {
    tx.update(ref(COLL.cji3Imports, importId), {
      status: "deleted",
      deletedAt: now(),
      deletedBy: actor,
      removed: lines.length,
    });
    audit(tx, {
      by: actor,
      kind: "cji3",
      entityId: importId,
      ref: `CJI3 upload ${record.fileName}`,
      jdaId: "",
      projectId: "",
      action: "delete",
      changes: [
        { field: "Lines removed", old: String(lines.length), new: "0" },
        ...(unpaid.length ? [{ field: "No longer Paid", old: unpaid.join(", "), new: "" }] : []),
      ],
    });
  });
  return { removed: lines.length, unpaid };
}

// Match again: every line of a file group that is not linked yet (new invoices may have come in).
export async function rematch(group: string, actor: string) {
  if (!isGroup(group)) throw new FinanceError("Please select which file this is: JDA 1 + JDA 2, or JDA 3.");
  const open = (await listLines(group)).filter(waiting);
  return matchLines(
    open.map((l) => l.id),
    actor,
  );
}

// Automatic matching whenever invoices change (owner, 2026-12-07: "I want it automatch"): after an invoice is
// added, edited (its number, project, date or amount), approved, rejected, restored or deleted, the waiting lines
// of its JDA's CJI3 file group are matched again, so nobody has to press Match again. A failure here never undoes
// the change that set it off: it is logged, and Match again still works.
export async function matchAfterInvoiceChange(jdaIds: string[], actor: string): Promise<void> {
  const groups = [...new Set(jdaIds.map((id) => JDAS.find((j) => j.id === id)?.cji3Group).filter(Boolean))];
  for (const g of groups as string[])
    try {
      await rematch(g, actor);
    } catch (e) {
      console.error(`Automatic CJI3 matching for ${g} failed:`, e instanceof Error ? e.message : e);
    }
}

// A person links a line to an invoice (or unlinks it, with no invoiceId). Both the invoice it leaves and
// the one it joins are settled in the same transaction, so one payment never pays two invoices (SWE-02).
export async function linkLine(lineIdIn: string, invoiceId: string, actor: string): Promise<StoredLine> {
  return transact(async (tx) => {
    const line = (await tx.get(ref(COLL.cji3Lines, lineIdIn))).data() as StoredLine | undefined;
    if (!line) throw new FinanceError("That CJI3 line no longer exists.", 404);
    const leaving = line.invoiceId && line.invoiceId !== invoiceId ? await readForSettling(tx, line.invoiceId) : null;
    const joining = invoiceId ? await readForSettling(tx, invoiceId) : null;
    if (joining) {
      const inv = joining.invoice;
      if (!inv || inv.deletedAt) throw new FinanceError("That invoice no longer exists.", 404);
      if (!candidatesFor({ ...line, reference: String(inv.invoiceNo), coObject: "" }, [inv]).length)
        throw new FinanceError(
          `Invoice ${inv.invoiceNo} is not in ${GROUPS[line.group as GroupId].label}, or it is rejected.`,
        );
      if (stageOf(inv) !== "paid" && !isApproved(inv))
        throw new FinanceError(
          `Invoice ${inv.invoiceNo} is not approved yet. Approve it first: a CJI3 line pays only approved invoices.`,
        );
      if (!inv.projectId || !isMonth(inv.month))
        throw new FinanceError(
          `Invoice ${inv.invoiceNo} has no project or payment month yet. Please complete it first.`,
        );
    }
    const next: StoredLine = {
      ...line,
      invoiceId,
      matchedBy: invoiceId ? actor : "",
      matchState: invoiceId ? line.matchState : "none",
      candidateIds: [],
    };
    tx.update(ref(COLL.cji3Lines, line.id), {
      invoiceId,
      matchedBy: next.matchedBy,
      matchState: next.matchState,
      candidateIds: [],
      // taken off by hand: never matched again by itself (it would go straight back); linked by hand: cleared
      unmatchedBy: invoiceId ? "" : actor,
      updatedAt: now(),
    });
    if (leaving) {
      const rest = leaving.lines.filter((l) => l.id !== line.id);
      writeSettlement(tx, settle(leaving.invoice, rest, actor), actor, `CJI3 line ${line.id} moved away`);
    }
    if (joining) {
      const all = [...joining.lines.filter((l) => l.id !== line.id), next];
      writeSettlement(tx, settle(joining.invoice, all, actor), actor, `CJI3 line ${line.id}, matched by hand`);
    }
    audit(tx, {
      by: actor,
      kind: "cji3",
      entityId: line.id,
      ref: `CJI3 ${line.reference || line.wbs}`,
      jdaId: joining?.invoice?.jdaId ?? "",
      projectId: joining?.invoice?.projectId ?? "",
      action: "match",
      changes: [
        {
          field: "Matched invoice",
          old: leaving?.invoice?.invoiceNo ?? (line.invoiceId ? line.invoiceId : ""),
          new: joining?.invoice?.invoiceNo ?? "",
        },
      ],
    });
    return next;
  });
}

// A person checked the amounts (a line with no MYR figure, bank charges…) and confirms that THESE lines pay
// the invoice. The confirmation holds for exactly this set of lines: if a line is added, moved or reversed
// later, the invoice is settled again by the amounts.
export async function confirmPaid(invoiceId: string, note: string, actor: string) {
  return transact(async (tx) => {
    const { invoice, lines } = await readForSettling(tx, invoiceId);
    if (!invoice || invoice.deletedAt) throw new FinanceError("That invoice no longer exists.", 404);
    if (!lines.length) throw new FinanceError(`No CJI3 line is matched to invoice ${invoice.invoiceNo}.`);
    if (stageOf(invoice) !== "paid" && !isApproved(invoice))
      throw new FinanceError(`Invoice ${invoice.invoiceNo} is not approved yet.`);
    const confirmed = {
      ...invoice,
      paidConfirmed: { lineIds: lines.map((l) => l.id), by: actor, at: now(), note: note.trim().slice(0, 500) },
    };
    const s = settle(confirmed, lines, actor);
    writeSettlement(
      tx,
      { ...s, invoice: s.invoice ?? confirmed },
      actor,
      `Confirmed by hand${note.trim() ? `: ${note.trim()}` : ""}`,
    );
    return s.invoice ?? confirmed;
  });
}
