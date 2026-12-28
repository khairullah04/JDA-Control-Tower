import type { Change } from "@/lib/finance/core";
import { STAGE_LABEL, type Stage } from "@/lib/finance/workflow";
import { cn } from "@/lib/utils";

// A record's history, laid out to be read (owner, 2026-11-20: the run-on lines were "too ugly"): the steps
// an invoice went through as a timeline, and the audit as one card per change with its fields in a table.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-19T10:21:…Z" -> "19 Nov 2026, 10:21" (UTC, as stored). */
export const when = (iso: string): string =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso)
    ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}, ${iso.slice(11, 16)}`
    : iso;

const STAGE_TONE: Partial<Record<Stage, string>> = {
  to_be_paid: "border-teal-200 bg-teal-50 text-teal-900",
  sent_to_pd: "border-teal-200 bg-teal-50 text-teal-900",
  paid: "border-emerald-200 bg-emerald-50 text-emerald-900",
  rejected: "border-red-200 bg-red-50 text-red-900",
};
function StagePill({ stage }: { stage: Stage }) {
  return (
    <span
      className={cn(
        "inline-block rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        STAGE_TONE[stage] ?? "border-zinc-200 bg-zinc-50 text-zinc-800",
      )}
    >
      {STAGE_LABEL[stage] ?? stage}
    </span>
  );
}

export type Step = { at: string; by: string; from: Stage; to: Stage; note: string; byCji3: boolean };
export function StepsTimeline({ steps, empty = "Entered; no steps yet." }: { steps: Step[]; empty?: string }) {
  if (!steps.length) return <p className="text-sm text-zinc-600">{empty}</p>;
  return (
    <ol className="relative space-y-4 border-l border-zinc-200 pl-5">
      {steps.map((s, i) => (
        <li key={i} className="relative">
          <span
            aria-hidden="true"
            className="absolute top-1.5 -left-[25px] size-2.5 rounded-full border-2 border-white bg-teal-600 ring-1 ring-teal-600"
          />
          <p className="text-xs text-zinc-500">{when(s.at)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
            <StagePill stage={s.from} />
            <span aria-label="to" className="text-zinc-400">
              →
            </span>
            <StagePill stage={s.to} />
          </p>
          <p className="mt-1 text-sm text-zinc-700">
            {s.byCji3 ? "By a CJI3 payment line" : `By ${s.by}`}
            {s.note && <span className="block text-zinc-600 italic">“{s.note}”</span>}
          </p>
        </li>
      ))}
    </ol>
  );
}

const ACTION: Record<string, string> = {
  create: "Created",
  edit: "Edited",
  stage: "Stage changed",
  delete: "Deleted",
  restore: "Restored",
  match: "CJI3 match",
  import: "Imported",
};
export const actionLabel = (a: string): string => ACTION[a] ?? a.charAt(0).toUpperCase() + a.slice(1);

/** The fields a change touched: field, before, after (a new record: field and value only). */
export function ChangesTable({ changes, created = false }: { changes: Change[]; created?: boolean }) {
  if (!changes.length) return null;
  return (
    <table className="mt-2 w-full border-collapse text-left text-sm">
      <thead>
        <tr className="text-xs text-zinc-500">
          <th className="py-1 pr-3 font-medium">Field</th>
          {!created && <th className="py-1 pr-3 font-medium">Before</th>}
          <th className="py-1 font-medium">{created ? "Value" : "After"}</th>
        </tr>
      </thead>
      <tbody>
        {changes.map((c, i) => (
          <tr key={i} className="border-t border-zinc-100 align-top">
            <td className="py-1 pr-3 whitespace-nowrap text-zinc-600">{c.field}</td>
            {!created && <td className="py-1 pr-3 text-zinc-500 line-through decoration-zinc-300">{c.old || "—"}</td>}
            <td className="py-1 text-zinc-900">{c.new || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type AuditEntry = { at: string; by: string; action: string; changes: Change[] };
export function AuditList({ entries, empty = "Nothing recorded yet." }: { entries: AuditEntry[]; empty?: string }) {
  if (!entries.length) return <p className="text-sm text-zinc-600">{empty}</p>;
  return (
    <ul className="space-y-3">
      {entries.map((a, i) => (
        <li key={i} className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="text-sm font-semibold text-zinc-900">{actionLabel(a.action)}</span>
            <span className="text-xs text-zinc-500">
              {when(a.at)} · {a.by}
            </span>
          </div>
          <ChangesTable changes={a.changes} created={a.action === "create"} />
        </li>
      ))}
    </ul>
  );
}
