import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listProjects } from "@/lib/data/projects";
import { getSettings } from "@/lib/data/settings";
import { GROUPS, type GroupId } from "@/lib/finance/cji3";
import { fromBps } from "@/lib/finance/money";
import { JDAS } from "@/lib/jdas";
import { Loading, PageTitle } from "@/components/bits";
import { ProjectForm, TaxRateForm } from "./project-forms";

// Each JDA's projects (what invoices and sanctioned amounts are booked to), and the register's settings.
export default function ProjectsPage() {
  return (
    <>
      <PageTitle title="Projects & settings">
        A project is added once and kept: invoices and sanctioned amounts are booked to it, so it cannot be renamed or
        removed here.
      </PageTitle>
      <Suspense fallback={<Loading what="projects" />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireUser();
  const [projects, settings] = await Promise.all([listProjects(), getSettings()]);
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 font-semibold">Projects</h2>
        <div className="mb-4 grid gap-4 md:grid-cols-3">
          {JDAS.map((j) => {
            const mine = projects.filter((p) => p.jdaId === j.id);
            return (
              <div key={j.id} className="rounded-lg border bg-white p-4">
                <h3 className="font-medium">{j.name}</h3>
                <p className="mt-1 text-sm text-zinc-700">
                  {mine.length ? mine.map((p) => p.name).join(", ") : "No projects yet."}
                </p>
              </div>
            );
          })}
        </div>
        <div className="rounded-lg border bg-white p-4">
          <ProjectForm />
        </div>
      </section>

      <section>
        <h2 className="mb-1 font-semibold">Tax rate</h2>
        <p className="mb-3 max-w-3xl text-sm text-zinc-600">
          Used for records entered from now on. Records already entered keep the rate they were entered with.
        </p>
        <div className="rounded-lg border bg-white p-4">
          <TaxRateForm percent={fromBps(settings.taxRateBps)} />
        </div>
      </section>

      <section>
        <h2 className="mb-1 font-semibold">CJI3 dates</h2>
        <p className="mb-3 max-w-3xl text-sm text-zinc-600">
          How each CJI3 file writes its dates. It is settled by the first file whose dates can only be read one way;
          every later file of that group is read the same way.
        </p>
        <ul className="rounded-lg border bg-white px-4 py-3 text-sm">
          {(Object.keys(GROUPS) as GroupId[]).map((g) => {
            const order = settings.cji3DateOrder[g];
            return (
              <li key={g}>
                {GROUPS[g].label}:{" "}
                {order ? (order === "dmy" ? "day first (31/12/2026)" : "month first (12/31/2026)") : "not settled yet"}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
