import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { getRecord } from "@/lib/data/records";
import { listProjects } from "@/lib/data/projects";
import { stageHistory } from "@/lib/data/stages";
import { listAudit } from "@/lib/data/audit";
import { linesOfInvoice } from "@/lib/data/cji3";
import { MATCH_LABEL } from "@/lib/finance/cji3";
import { fmt, money } from "@/lib/finance/money";
import { STAGE_LABEL, stageOf, isApproved } from "@/lib/finance/workflow";
import { totalOf, type Status } from "@/lib/finance/core";
import { Loading, PageTitle, StatusBadge } from "@/components/bits";
import { ConfirmAction } from "@/components/confirm-action";
import { InvoiceForm } from "../invoice-form";
import { StageButtons } from "../stage-buttons";
import { confirmInvoicePaid } from "../actions";
import { AuditList, StepsTimeline } from "@/components/history";

// One invoice: where it stands, the steps that can be taken now, its CJI3 lines, its history, and an edit form.
export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Loading what="the invoice" />}>
      <Invoice params={params} />
    </Suspense>
  );
}

async function Invoice({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const inv = await getRecord("entry", id);
  if (!inv) notFound();
  const [projects, history, audit, lines] = await Promise.all([
    listProjects(),
    stageHistory(id),
    listAudit({ entityId: id, limit: 50 }),
    linesOfInvoice(id),
  ]);
  const stage = stageOf(inv);
  const toCheck = lines.some((l) => ["amount_differs", "vendor_differs", "part_paid"].includes(l.matchState));
  const values = Object.fromEntries(
    [
      "jdaId",
      "projectId",
      "partner",
      "vendor",
      "invoiceNo",
      "documentDate",
      "dueDate",
      "month",
      "currency",
      "rate",
      "description",
      "remarks",
      "fileUrl",
    ].map((k) => [k, String(inv[k] ?? "")]),
  );
  values.amount = inv.netMinor == null ? "" : fmt(inv.netMinor, inv.currency, true);
  values.taxRate = inv.taxRateBps == null ? "" : String(inv.taxRateBps / 100);
  return (
    <>
      <PageTitle
        title={`Invoice ${inv.invoiceNo || "(no number)"}`}
        actions={<StageButtons id={id} invoice={inv} deleted={!!inv.deletedAt} />}
      >
        <Link href="/invoices" className="underline">
          ← Invoices
        </Link>
      </PageTitle>
      <div className="mb-6 flex flex-wrap items-center gap-4 rounded-lg border bg-white px-4 py-3 text-sm">
        <StatusBadge status={inv.status as Status} />
        <span>{inv.deletedAt ? "Deleted" : STAGE_LABEL[stage]}</span>
        <span>
          {inv.jdaName} · {inv.projectCode} · {inv.partner}
        </span>
        <span className="font-mono">
          {money(inv.netMinor, inv.currency)} → {money(totalOf(inv).minor, totalOf(inv).currency)} with tax
        </span>
        {inv.status === "paid" && (
          <span className="font-mono text-emerald-800">
            Paid {money(typeof inv.paidMinor === "number" ? inv.paidMinor : inv.grossMyrMinor)} (
            {String(inv.paidMonth ?? "")})
          </span>
        )}
        {inv.status === "approved" && typeof inv.partPaidMinor === "number" && (
          <span className="font-mono text-emerald-800">
            Part paid so far {money(inv.partPaidMinor)} (counts as spent)
          </span>
        )}
        {!!inv.missing?.length && <span className="text-amber-800">Incomplete: {inv.missing.join("; ")}</span>}
      </div>

      <section className="mb-8">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">CJI3 payment lines</h2>
          {toCheck && stage !== "paid" && isApproved(inv) && (
            <ConfirmAction
              label="Confirm invoice Paid"
              title="Confirm these lines pay the invoice"
              description="The amounts do not agree to the sen, or a line names another vendor. Confirm only after checking (bank charges, rounding, the vendor). The confirmation holds for exactly these lines."
              note="required"
              run={confirmInvoicePaid.bind(null, id)}
              variant="default"
            />
          )}
        </div>
        {lines.length ? (
          <ul className="divide-y rounded-lg border bg-white text-sm">
            {lines.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <span>
                  {l.postingDate} · {l.reference} · {l.documentType}
                </span>
                <span className="font-mono">{l.valueCoAreaMinor == null ? "—" : money(l.valueCoAreaMinor)}</span>
                <span className="text-zinc-600">{MATCH_LABEL[l.matchState]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-600">No CJI3 line matches it yet.</p>
        )}
      </section>

      <section className="mb-8">
        <h2 id="edit" className="mb-2 scroll-mt-24 font-semibold">
          Edit
        </h2>
        <InvoiceForm projects={projects} values={values} id={id} updatedAt={inv.updatedAt} locked={stage === "paid"} />
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div>
          <h2 className="mb-2 font-semibold">Steps</h2>
          <StepsTimeline steps={history} />
        </div>
        <div>
          <h2 className="mb-2 font-semibold">Audit</h2>
          <AuditList entries={audit} />
        </div>
      </section>
    </>
  );
}
