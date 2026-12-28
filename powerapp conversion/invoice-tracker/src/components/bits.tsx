import type { ReactNode } from "react";
import { STATUS_LABEL, type Status } from "@/lib/finance/core";
import { cn } from "@/lib/utils";

// Small pieces every page uses.
// Status colours (owner, 2026-10-27): Approved is blue (approved, not yet paid), Paid is green.
const TONE: Record<Status, string> = {
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-blue-100 text-blue-900",
  paid: "bg-emerald-100 text-emerald-900",
  rejected: "bg-red-100 text-red-900",
};
export function StatusBadge({ status, title }: { status?: Status; title?: string }) {
  if (!status) return null;
  return (
    <span title={title} className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-semibold", TONE[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function PageTitle({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children && <p className="mt-1 max-w-3xl text-sm text-zinc-600">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return <p className="text-sm text-zinc-600">Loading {what}…</p>;
}

export function Figure({ label, value, tone }: { label: string; value: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg border bg-white px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</p>
      <p
        className={cn(
          "mt-1 font-mono text-lg font-semibold",
          tone === "bad" && "text-red-700",
          tone === "good" && "text-emerald-700",
        )}
      >
        {value}
      </p>
    </div>
  );
}
