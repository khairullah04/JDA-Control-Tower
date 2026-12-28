import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listProjects } from "@/lib/data/projects";
import { listRecords } from "@/lib/data/records";
import { rowId } from "@/lib/finance/core";
import { fmt, money } from "@/lib/finance/money";
import { JDAS, isJdaId } from "@/lib/jdas";
import { cn } from "@/lib/utils";
import { Loading, PageTitle } from "@/components/bits";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DeleteSanctioned } from "./row-buttons";
import { SanctionedForm } from "./sanctioned-form";

// Sanctioned amounts: the plan, month by month. The Payment Table sets what was paid against these.
// JDA > project > partner (owner, 2026-12-08): a tab per JDA and per project; under each project, a table per
// partner with its months.
type Search = Promise<{ jda?: string; project?: string; deleted?: string }>;
const groupBy = <T,>(items: T[], key: (t: T) => string) => {
  const out = new Map<string, T[]>();
  for (const i of items) out.set(key(i), [...(out.get(key(i)) ?? []), i]);
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
};
const tabClass = (on: boolean, strong = false) =>
  cn(
    "rounded-md px-3 py-1.5 text-sm",
    strong && "px-4 py-2 font-semibold",
    on
      ? strong
        ? "bg-zinc-900 text-white"
        : "bg-teal-800 text-white"
      : "border bg-white text-zinc-700 hover:bg-zinc-100",
  );

export default function SanctionedPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle title="Sanctioned amounts">
        What was sanctioned, by JDA, then project, then partner, month by month. Tax is added at the register&apos;s
        rate unless you give another.
      </PageTitle>
      <Suspense fallback={<Loading what="sanctioned amounts" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  await requireUser();
  const f = await searchParams;
  const deleted = f.deleted === "1";
  const jdaId = f.jda && isJdaId(f.jda) ? f.jda : JDAS[0].id;
  const [all, projects] = await Promise.all([listRecords("sanctioned", { jdaId, deleted }), listProjects()]);
  const mine = projects.filter((p) => p.jdaId === jdaId);
  const project = mine.find((p) => p.id === f.project);
  const link = (extra: Record<string, string>) =>
    `/sanctioned?${new URLSearchParams({ ...(deleted ? { deleted: "1" } : {}), ...extra })}`;
  const shown = all
    .filter((s) => !project || s.projectId === project.id)
    .sort(
      (a, b) =>
        a.month.localeCompare(b.month) ||
        a.projectCode.localeCompare(b.projectCode) ||
        a.partner.localeCompare(b.partner),
    );
  return (
    <>
      <section className="mb-8 rounded-lg border bg-white p-4">
        <h2 className="mb-3 font-semibold">Add</h2>
        {projects.length ? (
          <SanctionedForm projects={projects} />
        ) : (
          <p className="text-sm text-zinc-600">
            Add a project first (
            <Link href="/projects" className="underline">
              Projects &amp; settings
            </Link>
            ): a sanctioned amount is booked to a project.
          </p>
        )}
      </section>

      <nav aria-label="JDA" className="mb-3 flex flex-wrap gap-2">
        {JDAS.map((j) => (
          <Link
            key={j.id}
            href={link({ jda: j.id })}
            aria-current={j.id === jdaId ? "page" : undefined}
            className={tabClass(j.id === jdaId, true)}
          >
            {j.name}
          </Link>
        ))}
      </nav>
      <nav aria-label="Project" className="mb-4 flex flex-wrap items-center gap-2 border-b pb-3">
        {[{ id: "", name: "All projects" }, ...mine].map((p) => (
          <Link
            key={p.id || "all"}
            href={link({ jda: jdaId, ...(p.id ? { project: p.id } : {}) })}
            aria-current={(project?.id ?? "") === p.id ? "page" : undefined}
            className={tabClass((project?.id ?? "") === p.id)}
          >
            {p.name}
          </Link>
        ))}
        <Link
          href={`/sanctioned?${new URLSearchParams({ jda: jdaId, ...(project ? { project: project.id } : {}), ...(deleted ? {} : { deleted: "1" }) })}`}
          className="ml-auto text-sm underline"
        >
          {deleted ? "Back to the live ones" : "Show deleted"}
        </Link>
      </nav>

      {!shown.length && (
        <p className="rounded-lg border bg-white p-6 text-sm text-zinc-600">
          {deleted ? "Nothing deleted." : "No sanctioned amounts yet."}
        </p>
      )}
      <div className="space-y-8">
        {groupBy(shown, (s) => s.projectCode).map(([code, projectRows]) => (
          <section key={code} aria-label={`Project ${code}`}>
            <h2 className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-lg font-semibold">Project {code}</span>
              <span className="text-xs text-zinc-600">
                With tax{" "}
                <b className="font-mono text-zinc-900">{fmt(projectRows.reduce((t, s) => t + s.grossMyrMinor, 0))}</b>{" "}
                MYR
              </span>
            </h2>
            <div className="space-y-4">
              {groupBy(projectRows, (s) => s.partner).map(([partner, rows]) => (
                <details key={partner} open className="group rounded-lg border bg-white">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-zinc-400 transition-transform group-open:rotate-90">
                        ▶
                      </span>
                      <span className="font-semibold">{partner}</span>
                      <span className="text-xs text-zinc-500">
                        {rows.length} month{rows.length === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="text-xs text-zinc-600">
                      With tax{" "}
                      <b className="font-mono text-zinc-900">{fmt(rows.reduce((t, s) => t + s.grossMyrMinor, 0))}</b>
                    </span>
                  </summary>
                  <div className="border-t">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>ID</TableHead>
                          <TableHead>Month</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead className="text-right">MYR</TableHead>
                          <TableHead className="text-right">With tax</TableHead>
                          <TableHead>MVP</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {rows.map((s) => {
                          const name = rowId(s.projectCode, s.partner, s.month);
                          return (
                            <TableRow key={s.id}>
                              <TableCell className="font-medium">
                                {deleted ? (
                                  name
                                ) : (
                                  <Link href={`/sanctioned/${s.id}`} className="underline">
                                    {name}
                                  </Link>
                                )}
                              </TableCell>
                              <TableCell>{s.month}</TableCell>
                              <TableCell className="text-right font-mono">{money(s.netMinor, s.currency)}</TableCell>
                              <TableCell className="text-right font-mono">{fmt(s.netMyrMinor)}</TableCell>
                              <TableCell className="text-right font-mono">{fmt(s.grossMyrMinor)}</TableCell>
                              <TableCell className="text-sm text-zinc-700">{s.mvp || "—"}</TableCell>
                              <TableCell className="max-w-72 text-sm whitespace-normal text-zinc-600">
                                {s.description}
                              </TableCell>
                              <TableCell>
                                <DeleteSanctioned id={s.id} name={name} deleted={deleted} />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
      <p className="mt-2 text-sm text-zinc-600">
        {shown.length} record{shown.length === 1 ? "" : "s"} · {fmt(shown.reduce((t, s) => t + s.grossMyrMinor, 0))} MYR
        with tax
      </p>
    </>
  );
}
