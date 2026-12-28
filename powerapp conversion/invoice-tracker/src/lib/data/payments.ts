import "server-only";
import type { DocumentData, Transaction } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { isMonth, refOf, type FinanceRecord } from "@/lib/finance/core";
import { lineMyr, paidAgainst, sameVendor, type Cji3Line, type MatchState } from "@/lib/finance/cji3";
import {
  applyMove,
  checkMove,
  isApproved,
  stageOf,
  unpaidStage,
  STAGE_LABEL,
  type Stage,
} from "@/lib/finance/workflow";
import type { Minor } from "@/lib/finance/money";
import { audit, COLL, newId, now, ref } from "./base";
import type { StoredRecord } from "./records";

// Settling an invoice against its CJI3 lines. The previous system changed an invoice step by step as
// lines came, went and were matched again, and some of those steps left it wrong (a reversal left it Paid,
// a re-matched line paid two invoices: reviews ACC-01, LOG-02, SWE-02). Here an invoice's payment state is
// worked out again from ALL its lines whenever anything about them changes, by one function, `settle`:
//
//   not live or rejected      its lines are let go (they can match another invoice)
//   not approved yet          its lines are held ("not_approved"); approving it settles it again
//   no project or month       held ("incomplete"): Paid would count nowhere (reviews LOG-01)
//   lines = invoice, to the sen     Paid (no tolerance: owner, 2026-10-27)
//   a person confirmed this set of lines     Paid, as confirmed
//   less                      part paid: not Paid; if it was Paid (a reversal), back to its stage
//   more, or an amount unknown     left for a person ("amount_differs"); not Paid
//   a line naming another vendor   left for a person ("vendor_differs"); not Paid (owner, 2026-12-07)
//
// A part payment counts as spent (owner, 2026-12-07: "yes"): the invoice keeps what its lines paid so far
// in `partPaidMinor`, which the Payment Table adds to what was paid. It is cleared once the invoice is Paid
// (then `paidMinor` counts) or no longer approved.
//
// When Paid, the invoice records what CJI3 paid: `paidMinor` (the lines' MYR, which is what counts as
// spent) and `paidMonth` (the latest posting month), so the paid figure is CJI3's, not the invoice's.

export type StoredLine = Cji3Line & {
  id: string;
  group: string;
  importId: string;
  invoiceId: string;
  matchState: MatchState;
  matchedBy: string;
  candidateIds: string[];
  /** Who took this line off its invoice by hand ("Undo"): it is then matched only by hand again (owner, 2026-12-07). */
  unmatchedBy?: string;
};
export type PaidConfirmation = { lineIds: string[]; by: string; at: string; note: string };
type Invoice = StoredRecord & {
  paidBy?: string[];
  paidMinor?: Minor | null;
  paidMonth?: string;
  paidConfirmed?: PaidConfirmation | null;
  partPaidMinor?: Minor | null;
  /** What CJI3 paid (MYR) in each month it posted a payment: the Payment Table counts it there (owner, 2026-12-08). */
  paidByMonth?: Record<string, Minor> | null;
};

/** What settling decided, before anything is written. */
export type Settlement = {
  invoice: Invoice | null;
  move: { from: Stage; to: Stage } | null;
  lines: { id: string; data: Partial<StoredLine> }[];
};

const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

// The pure part: given the invoice (or nothing) and every line now linked to it, what changes.
export function settle(invoice: Invoice | null, lines: StoredLine[], actor: string): Settlement {
  const at = now();
  const lineState = (state: MatchState, extra: Partial<StoredLine> = {}) =>
    lines
      .filter(
        (l) =>
          l.matchState !== state || Object.entries(extra).some(([k, v]) => JSON.stringify(l[k]) !== JSON.stringify(v)),
      )
      .map((l) => ({ id: l.id, data: { matchState: state, ...extra } }));
  if (!invoice || invoice.deletedAt || stageOf(invoice) === "rejected")
    return { invoice: null, move: null, lines: lineState("none", { invoiceId: "", matchedBy: "" }) };

  const stage = stageOf(invoice);
  // what the invoice records as part paid, after this settlement
  const done = (s: Settlement, part: Minor | null = null, months?: Record<string, Minor> | null): Settlement => {
    const base = s.invoice ?? invoice;
    const same =
      (base.partPaidMinor ?? null) === part &&
      (months === undefined || JSON.stringify(base.paidByMonth ?? null) === JSON.stringify(months));
    return same
      ? s
      : { ...s, invoice: { ...base, partPaidMinor: part, ...(months !== undefined && { paidByMonth: months }) } };
  };
  const unpay = (): Settlement => {
    if (stage !== "paid") return { invoice: null, move: null, lines: [] };
    const to = unpaidStage(invoice);
    const next = applyMove(invoice, to, { at, by: actor }) as Invoice;
    return {
      invoice: { ...next, paidBy: [], paidMinor: null, paidMonth: "", paidByMonth: null, paidConfirmed: null },
      move: { from: stage, to },
      lines: [],
    };
  };
  if (stage !== "paid" && !isApproved(invoice)) return done({ ...unpay(), lines: lineState("not_approved") });
  if (!invoice.projectId || !isMonth(invoice.month)) return done({ ...unpay(), lines: lineState("incomplete") });
  if (!lines.length) return done(unpay());

  // A foreign-currency invoice is compared in its own currency (the lines' Value TranCurr), as it has no MYR
  // until it is paid; what CJI3 paid in MYR (Val/COArea) is what counts as spent (owner, 2026-12-08). An MYR
  // invoice, or an older one stored with a rate, is compared in MYR.
  const sumOf = (vals: (number | null)[]) =>
    vals.every((v) => v !== null) ? vals.reduce((t: number, v) => t + (v as number), 0) : NaN;
  const own = !!invoice.currency && invoice.currency !== "MYR" && typeof invoice.grossMinor === "number";
  const total = sumOf(lines.map((l) => lineMyr(l))); // MYR, as CJI3 paid it
  const compared = own ? sumOf(lines.map((l) => (l.currency === invoice.currency ? l.valueTranMinor : null))) : total;
  const target = own ? (invoice.grossMinor as number) : invoice.grossMyrMinor;
  const result = paidAgainst(target, compared);
  // what CJI3 paid in each month it posted a payment (MYR); none when a line has no MYR figure
  const byMonth = (): Record<string, Minor> | null => {
    if (!Number.isFinite(total)) return null;
    const out: Record<string, Minor> = {};
    for (const l of lines)
      out[l.postingDate.slice(0, 7)] = (out[l.postingDate.slice(0, 7)] ?? 0) + (lineMyr(l) as Minor);
    return out;
  };
  const ids = lines.map((l) => l.id);
  const confirmed = !!invoice.paidConfirmed && sameIds(invoice.paidConfirmed.lineIds, ids);
  const amountCheck = {
    lines: Number.isFinite(compared) ? compared : null,
    invoice: target,
    currency: own ? invoice.currency : "MYR",
  };
  const keepConfirmed = (back: Settlement): Settlement => ({
    ...back,
    invoice: back.invoice ? { ...back.invoice, paidConfirmed: invoice.paidConfirmed ?? null } : null,
  });
  if (!confirmed && !lines.every((l) => sameVendor(l, invoice)))
    return done({
      ...keepConfirmed(unpay()),
      lines: lineState("vendor_differs", { amountCheck } as Partial<StoredLine>),
    });

  if (result === "equal" || confirmed) {
    const paidMonth =
      lines
        .map((l) => l.postingDate.slice(0, 7))
        .sort()
        .at(-1) ?? "";
    const paid = {
      paidBy: [...ids].sort(),
      paidMinor: Number.isFinite(total) ? total : own ? null : invoice.grossMyrMinor,
      paidMonth,
      paidByMonth: byMonth(),
      paidConfirmed: confirmed ? invoice.paidConfirmed : null,
    };
    const lineUpdates = lineState(result === "equal" ? "paid" : "manual", { amountCheck } as Partial<StoredLine>);
    if (stage === "paid") {
      const same =
        sameIds(invoice.paidBy ?? [], paid.paidBy) &&
        invoice.paidMinor === paid.paidMinor &&
        invoice.paidMonth === paidMonth &&
        JSON.stringify(invoice.paidByMonth ?? null) === JSON.stringify(paid.paidByMonth);
      return done({ invoice: same ? null : { ...invoice, ...paid }, move: null, lines: lineUpdates });
    }
    if (checkMove(invoice, "paid", { byCji3: true }))
      return done({ invoice: null, move: null, lines: lineState("not_approved") });
    const next = applyMove(invoice, "paid", { at, by: actor }) as Invoice;
    return done({ invoice: { ...next, ...paid }, move: { from: stage, to: "paid" }, lines: lineUpdates });
  }
  // Not (or no longer) paid: a part payment, a reversal, too much, or an amount that cannot be compared.
  const state: MatchState = result === "less" ? "part_paid" : "amount_differs";
  return done(
    { ...keepConfirmed(unpay()), lines: lineState(state, { amountCheck } as Partial<StoredLine>) },
    state === "part_paid" && Number.isFinite(total) ? total : null,
    state === "part_paid" && Number.isFinite(total) ? byMonth() : null,
  );
}

// Reads an invoice and its linked lines inside a transaction (reads come before any write).
export async function readForSettling(tx: Transaction, invoiceId: string) {
  const inv = await tx.get(ref(COLL.invoices, invoiceId));
  const lines = await tx.get(db().collection(COLL.cji3Lines).where("invoiceId", "==", invoiceId));
  return {
    invoice: (inv.data() as Invoice | undefined) ?? null,
    lines: lines.docs.map((d) => d.data() as StoredLine),
  };
}

// Writes what `settle` decided, with the stage history and audit lines that go with it.
export function writeSettlement(tx: Transaction, s: Settlement, actor: string, why: string): void {
  if (s.invoice) {
    s.invoice.updatedAt = now();
    s.invoice.updatedBy = actor;
    tx.set(ref(COLL.invoices, s.invoice.id), s.invoice as DocumentData);
  }
  if (s.invoice && s.move) recordMove(tx, s.invoice, s.move.from, s.move.to, why, actor, true);
  for (const l of s.lines) tx.update(ref(COLL.cji3Lines, l.id), { ...l.data, updatedAt: now() });
}

// A stage move: its line in the invoice's history, and in the audit log.
export function recordMove(
  tx: Transaction,
  inv: FinanceRecord,
  from: Stage,
  to: Stage,
  note: string,
  actor: string,
  byCji3: boolean,
) {
  const at = now();
  tx.set(ref(COLL.stages, newId(COLL.stages)), {
    at,
    by: actor,
    entityId: inv.id,
    jdaId: inv.jdaId,
    projectId: inv.projectId,
    ref: refOf("entry", inv),
    from,
    to,
    note,
    byCji3,
  });
  audit(tx, {
    at,
    by: actor,
    kind: "entry",
    entityId: String(inv.id),
    ref: refOf("entry", inv),
    jdaId: inv.jdaId,
    projectId: inv.projectId,
    action: "stage",
    changes: [{ field: "Stage", old: STAGE_LABEL[from], new: STAGE_LABEL[to] + (note ? ` (${note})` : "") }],
  });
}
