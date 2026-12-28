import "server-only";
import { db } from "@/lib/firebase/admin";
import { refOf } from "@/lib/finance/core";
import { applyMove, checkMove, MOVES, stageOf, type Move, type Stage } from "@/lib/finance/workflow";
import { COLL, transact } from "./base";
import { readForSettling, recordMove, settle, writeSettlement } from "./payments";
import type { StoredRecord } from "./records";
import { withTimeLimit } from "./time-limit";
import { matchAfterInvoiceChange } from "./cji3";
import { getRecord } from "./records";

// Moving invoices by hand: Approve, Undo approval, Reject, Restore (and the older routing moves). Each
// invoice is its own transaction: the move, its history line, its audit line, and the settling against its
// CJI3 lines that the move causes (approving pays a line that was waiting; rejecting lets its lines go).
// Paid is never a move a person makes: it comes from CJI3 (payments.ts).

/** Whether this person may make this move ('' when they may), from the role lists: see the API routes. */
export type May = (move: Move, invoice: StoredRecord) => string;

export type MoveResult = {
  changed: StoredRecord[];
  refused: { id: string; ref: string; why: string }[];
};

export async function moveStage(
  ids: string[],
  to: string,
  { note = "", may = () => "" }: { note?: string; may?: May },
  actor: string,
): Promise<MoveResult> {
  const text = note.trim().slice(0, 1000);
  const result: MoveResult = { changed: [], refused: [] };
  for (const id of [...new Set(ids)]) {
    const outcome = await transact(async (tx) => {
      const { invoice, lines } = await readForSettling(tx, id);
      if (!invoice) return { refused: "That invoice no longer exists." };
      const why =
        checkMove(invoice, to, { note: text }) ||
        may(
          MOVES.find((m) => m.from === stageOf(invoice) && m.to === to)!,
          invoice,
        );
      if (why) return { refused: why, invoice };
      const from = stageOf(invoice);
      const moved = applyMove(invoice, to as Stage, { at: new Date().toISOString(), by: actor });
      moved.updatedAt = moved.stageAt as string;
      moved.updatedBy = actor;
      tx.set(db().collection(COLL.invoices).doc(id), moved);
      recordMove(tx, moved, from, to as Stage, text, actor, false);
      const s = settle(moved, lines, actor); // what this move means for its CJI3 lines
      writeSettlement(tx, s, actor, `CJI3 line${s.lines.length === 1 ? "" : "s"} waiting for approval`);
      return { invoice: (s.invoice ?? moved) as StoredRecord };
    });
    if ("refused" in outcome && outcome.refused)
      result.refused.push({ id, ref: outcome.invoice ? refOf("entry", outcome.invoice) : id, why: outcome.refused });
    else result.changed.push(outcome.invoice as StoredRecord);
  }
  // approving (or rejecting, restoring) can let a waiting CJI3 line pay an invoice, or pay another one
  if (result.changed.length) {
    await matchAfterInvoiceChange([...new Set(result.changed.map((r) => r.jdaId))], actor);
    result.changed = await Promise.all(result.changed.map(async (r) => (await getRecord("entry", r.id)) ?? r));
  }
  return result;
}

/** One line of an invoice's history. */
export type StageLine = { at: string; by: string; from: Stage; to: Stage; note: string; byCji3: boolean };
export async function stageHistory(invoiceId: string): Promise<StageLine[]> {
  const snap = await withTimeLimit(db().collection(COLL.stages).where("entityId", "==", invoiceId).get());
  return snap.docs.map((d) => d.data() as StageLine).sort((a, b) => a.at.localeCompare(b.at));
}
