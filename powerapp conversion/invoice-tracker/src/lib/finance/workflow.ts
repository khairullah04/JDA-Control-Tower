// The stages an invoice goes through, and the moves allowed between them. Pure functions, shared by
// the browser and the server (which refuses any move that is not here).
// Ported unchanged from the previous system (web/control-tower/invoices/js/finance/workflow.js).
//
// Three steps, as the owner set them (2026-10-27):
//   Pending   the invoice is in (from the Microsoft List, an import, or by hand): Received, With PM,
//             Pending Lead approval
//   Approved  a person approves it (Approve: To Be Paid). Nothing can tell from outside that a payment
//             was approved, so this is always done by hand; it can be undone, with a reason.
//   Paid      only when a CJI3 line shows the payment. A line for an invoice not yet approved is held,
//             and pays it the moment it is approved.
//
// The register's own `status` (pending / approved / paid / rejected) is what the Payment Table reads,
// so it is worked out from the stage and never set on its own.
import type { Status } from "./core";

export const STAGES = ["received", "with_pm", "pending_lead", "sent_to_pd", "to_be_paid", "paid", "rejected"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  received: "Received",
  with_pm: "With PM for validation",
  pending_lead: "Pending Lead approval",
  sent_to_pd: "Sent to PD",
  to_be_paid: "To Be Paid",
  paid: "Paid",
  rejected: "Rejected",
};
const isStage = (s: unknown): s is Stage => STAGES.includes(s as Stage);

/** What the workflow needs to know about an invoice. */
export type StagedInvoice = {
  stage?: string;
  status?: string;
  route?: string;
  paidFrom?: string;
  deletedAt?: string | null;
  missing?: string[];
  [key: string]: unknown;
};
export type Move = {
  from: Stage;
  to: Stage;
  action: string;
  note?: true;
  route?: "direct" | "validation";
  by?: "cji3";
};

// The stages a CJI3 line may pay: approved ones only.
export const PAYABLE: Stage[] = ["to_be_paid", "sent_to_pd"];
const OPEN: Stage[] = ["received", "with_pm", "pending_lead", "sent_to_pd", "to_be_paid"];

// Every move a person may make: from, to, what the button says, and whether a note is required.
// Route 1 (Received straight to Sent to PD, skipping the PM and the Lead) is gone (owner, 2026-12-08: "we not using
// that any more"): it made an invoice payable without anyone approving it. The stage stays only for an invoice
// already in it, which CJI3 can still pay.
// Paid is reached by matching a CJI3 line (`by: 'cji3'`), never by a button; a wrong match is undone
// back to the stage the invoice was in (`paidFrom`).
export const MOVES: Move[] = [
  { from: "received", to: "with_pm", action: "Route 2: send to PM for validation", route: "validation" },
  { from: "with_pm", to: "pending_lead", action: "Validated: send to Project Lead" },
  { from: "with_pm", to: "received", action: "Return to intake", note: true },
  { from: "received", to: "to_be_paid", action: "Approve" },
  { from: "with_pm", to: "to_be_paid", action: "Approve" },
  { from: "pending_lead", to: "to_be_paid", action: "Approve" },
  { from: "to_be_paid", to: "pending_lead", action: "Undo approval", note: true },
  { from: "received", to: "rejected", action: "Reject", note: true },
  { from: "with_pm", to: "rejected", action: "Reject", note: true },
  { from: "pending_lead", to: "rejected", action: "Reject", note: true },
  { from: "pending_lead", to: "with_pm", action: "Return to PM", note: true },
  { from: "rejected", to: "pending_lead", action: "Restore from archive", note: true },
  ...PAYABLE.map((from): Move => ({ from, to: "paid", action: "Paid (CJI3)", by: "cji3" })),
  ...OPEN.map((to): Move => ({ from: "paid", to, action: "Undo the CJI3 match", by: "cji3" })),
];

// What the Payment Table sees for each stage.
const STATUS_OF: Record<Stage, Status> = {
  received: "pending",
  with_pm: "pending",
  pending_lead: "pending",
  sent_to_pd: "approved",
  to_be_paid: "approved",
  paid: "paid",
  rejected: "rejected",
};
export const statusFor = (stage: Stage): Status => STATUS_OF[stage];
// An invoice entered before the process existed has no stage: it is read from its status.
const STAGE_OF: Record<string, Stage> = {
  pending: "received",
  approved: "to_be_paid",
  paid: "paid",
  rejected: "rejected",
};
export const stageOf = (entry: StagedInvoice | null | undefined): Stage =>
  isStage(entry?.stage) ? entry.stage : STAGE_OF[String(entry?.status)] || "received";

export const isApproved = (entry: StagedInvoice): boolean => PAYABLE.includes(stageOf(entry));
// Which route an invoice took: as recorded, or (for one entered before the process) as its stage implies.
// (One paid before the process existed is taken as Route 2, so a wrong CJI3 match can be undone to To Be Paid.)
export const routeOf = (entry: StagedInvoice | null | undefined): string =>
  entry?.route ||
  (stageOf(entry) === "sent_to_pd"
    ? "direct"
    : (["with_pm", "pending_lead", "to_be_paid", "rejected", "paid"] as Stage[]).includes(stageOf(entry))
      ? "validation"
      : "");
// Where an invoice goes back to when the CJI3 match that paid it is undone: the stage it was in, or
// (paid before this was recorded) To Be Paid, or Sent to PD on Route 1.
export const unpaidStage = (entry: StagedInvoice): Stage =>
  isStage(entry?.paidFrom) && OPEN.includes(entry.paidFrom)
    ? entry.paidFrom
    : routeOf(entry) === "direct"
      ? "sent_to_pd"
      : "to_be_paid";

// Who makes each move. Until the role lists are filled in, anyone signed in may.
export const ROLES = {
  accountant1: "Accountant 1",
  pm: "Project Manager",
  lead: "Project Lead",
  accountant2: "Accountant 2",
};
export type Role = keyof typeof ROLES | "approver";
// Approving (and undoing it), rejecting and restoring are the Project Manager's or the Project Lead's: either list may.
export const roleFor = (move: Move): Role | undefined =>
  move.by === "cji3"
    ? "accountant2"
    : (["to_be_paid", "rejected"] as Stage[]).includes(move.to) ||
        (["to_be_paid", "rejected"] as Stage[]).includes(move.from)
      ? "approver"
      : (
          { received: "accountant1", with_pm: "pm", pending_lead: "lead", rejected: "lead" } as Partial<
            Record<Stage, Role>
          >
        )[move.from];

// The moves that can be made on an invoice now, by a person or (`byCji3`) by a CJI3 match.
export const movesFrom = (entry: StagedInvoice, { byCji3 = false } = {}): Move[] => {
  const stage = stageOf(entry);
  return MOVES.filter(
    (m) => m.from === stage && !!m.by === byCji3 && (m.from !== "paid" || m.to === unpaidStage(entry)),
  );
};

// Whether `entry` may go to `to` this way, and if not, why. `byCji3` is a move made by matching a CJI3 line.
export function checkMove(entry: StagedInvoice, to: string, { note = "", byCji3 = false } = {}): string {
  if (entry?.deletedAt) return "This invoice has been deleted. Restore it first.";
  if (!isStage(to)) return "Unknown stage.";
  const stage = stageOf(entry);
  const move = movesFrom(entry, { byCji3 }).find((m) => m.to === to);
  if (!move)
    return `An invoice that is ${STAGE_LABEL[stage]} cannot be moved to ${STAGE_LABEL[to]}${byCji3 ? "" : " by hand"}.`;
  if (move.note && !String(note).trim()) return `Please give a reason for "${move.action}".`;
  if ((to === "sent_to_pd" || to === "to_be_paid") && entry.missing?.length)
    return `This invoice is incomplete (${entry.missing.join("; ")}). Please complete it first.`;
  return "";
}

// The invoice after the move: its stage, the status that goes with it, its route, and archived or not.
export function applyMove<T extends StagedInvoice>(entry: T, to: Stage, { at, by }: { at: string; by: string }): T {
  const move = MOVES.find((m) => m.from === stageOf(entry) && m.to === to);
  const next: StagedInvoice = { ...entry, stage: to, status: statusFor(to), stageAt: at, stageBy: by };
  if (move?.route && move.from === "received") next.route = move.route;
  if (to === "received") next.route = "";
  if (to === "paid") next.paidFrom = stageOf(entry);
  else if (stageOf(entry) === "paid") next.paidFrom = "";
  next.archivedAt = to === "rejected" ? at : null;
  return next as T;
}
