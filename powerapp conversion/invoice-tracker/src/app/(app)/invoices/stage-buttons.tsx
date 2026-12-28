"use client";
import { ConfirmAction } from "@/components/confirm-action";
import { movesFrom, type StagedInvoice } from "@/lib/finance/workflow";
import { moveInvoice, deleteInvoice } from "./actions";

// The steps a person can take on an invoice now (owner, 2026-10-27): Approve, Undo approval, Reject,
// Restore. Paid is never a button: it comes from CJI3.
const SHOWN: Record<
  string,
  {
    label: string;
    title: string;
    description: string;
    note: "optional" | "required";
    variant?: "default" | "destructive";
  }
> = {
  to_be_paid: {
    label: "Approve",
    title: "Approve this invoice",
    description:
      "It becomes Approved. It becomes Paid only when a CJI3 line shows the payment (at once, if one is already waiting).",
    note: "optional",
    variant: "default",
  },
  rejected: {
    label: "Reject",
    title: "Reject this invoice",
    description: "It becomes Rejected: it stops counting, and no CJI3 line will pay it. It can be restored later.",
    note: "required",
    variant: "destructive",
  },
};

export function StageButtons({ id, invoice, deleted }: { id: string; invoice: StagedInvoice; deleted: boolean }) {
  if (deleted)
    return (
      <ConfirmAction
        label="Restore"
        title="Restore this invoice"
        description="It comes back as it was before it was deleted."
        run={() => deleteInvoice(id, true)}
      />
    );
  const moves = movesFrom(invoice).filter(
    (m) =>
      m.to === "to_be_paid" ||
      m.to === "rejected" ||
      (m.to === "pending_lead" && (m.from === "to_be_paid" || m.from === "rejected")),
  );
  return (
    <div className="flex flex-wrap gap-2">
      {moves.map((m) => {
        const shown =
          SHOWN[m.to] ??
          (m.from === "to_be_paid"
            ? {
                label: "Undo approval",
                title: "Undo the approval",
                description: "It goes back to Pending.",
                note: "required" as const,
              }
            : {
                label: "Restore",
                title: "Restore this rejected invoice",
                description: "It goes back to Pending.",
                note: "required" as const,
              });
        return <ConfirmAction key={m.to} {...shown} run={(note) => moveInvoice(id, m.to, note)} />;
      })}
      {invoice.status !== "paid" && (
        <ConfirmAction
          label="Delete"
          variant="destructive"
          title="Delete this invoice"
          description="It stops counting at once. It can be restored from the deleted list."
          run={() => deleteInvoice(id, false)}
        />
      )}
    </div>
  );
}
