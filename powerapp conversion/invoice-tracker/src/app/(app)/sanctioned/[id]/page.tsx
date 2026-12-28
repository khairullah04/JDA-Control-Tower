import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listAudit } from "@/lib/data/audit";
import { listProjects } from "@/lib/data/projects";
import { getRecord } from "@/lib/data/records";
import { refOf } from "@/lib/finance/core";
import { fmt } from "@/lib/finance/money";
import { Loading, PageTitle } from "@/components/bits";
import { DeleteSanctioned } from "../row-buttons";
import { AuditList } from "@/components/history";
import { SanctionedForm } from "../sanctioned-form";

// One month's sanctioned amount: edit it, and see every change made to it.
export default function SanctionedRecordPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Loading what="the sanctioned amount" />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const rec = await getRecord("sanctioned", id);
  if (!rec) notFound();
  const [projects, audit] = await Promise.all([listProjects(), listAudit({ entityId: id, limit: 50 })]);
  const values = Object.fromEntries(
    ["jdaId", "projectId", "partner", "month", "currency", "rate", "mvp", "description", "remarks"].map((k) => [
      k,
      String(rec[k] ?? ""),
    ]),
  );
  values.amount = rec.netMinor == null ? "" : fmt(rec.netMinor, rec.currency, true);
  values.taxRate = rec.taxRateBps == null ? "" : String(rec.taxRateBps / 100);
  const name = refOf("sanctioned", rec);
  return (
    <>
      <PageTitle title={name} actions={<DeleteSanctioned id={id} name={name} deleted={!!rec.deletedAt} />}>
        <Link href="/sanctioned" className="underline">
          ← Sanctioned amounts
        </Link>
      </PageTitle>
      {rec.deletedAt ? (
        <p className="mb-8 text-sm text-amber-800">This sanctioned amount is deleted. Restore it to edit it.</p>
      ) : (
        <section className="mb-8 rounded-lg border bg-white p-4">
          <SanctionedForm projects={projects} values={values} id={id} updatedAt={rec.updatedAt} />
        </section>
      )}
      <h2 className="mb-2 font-semibold">Audit</h2>
      <AuditList entries={audit} />
    </>
  );
}
