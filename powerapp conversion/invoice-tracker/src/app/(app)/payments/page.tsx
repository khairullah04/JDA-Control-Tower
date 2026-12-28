import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { paymentRows, type PaymentLine } from "@/lib/data/payment-table";
import { listProjects } from "@/lib/data/projects";
import { fmt, ringgit } from "@/lib/finance/money";
import { JDAS, isJdaId } from "@/lib/jdas";
import { Figure, Loading, PageTitle } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// The Payment Table, laid out as the owner's sheet (2026-11-23), now JDA > project > partner (owner, 2026-12-08):
// one tab per JDA, one per project; under each project, one table per partner, found from the data (a new partner of that JDA gets its own table by itself); a row per partner and
// month with the sheet's columns (ID, Month (PT), Partner, PT Amount (MYR), PT Amount w TAX, Total Amt
// Invoiced, Total Amount Paid, Remaining, MVP). Projects are real now (AISEK, GEB…): shown. Nothing here is stored: every figure is added up from the records under it. Paid is what
// CJI3 paid; invoiced is every live invoice, paid or not.
type Search = Promise<{ jda?: string; year?: string; project?: string }>;
const select = "h-9 rounded-md border bg-white px-3 text-sm";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (m: string) =>
  /^\d{4}-\d{2}$/.test(m) ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : m;

type Sums = { pt: number; withTax: number; invoiced: number; paid: number };
const sums = (rows: PaymentLine[]): Sums =>
  rows.reduce(
    (t, r) => ({
      pt: t.pt + (r.sanctioned.length ? r.ptMyrMinor : 0),
      withTax: t.withTax + (r.sanctioned.length ? r.withTaxMinor : 0),
      invoiced: t.invoiced + r.invoicedMinor,
      paid: t.paid + r.actualMinor,
    }),
    { pt: 0, withTax: 0, invoiced: 0, paid: 0 },
  );
const groupBy = <T,>(items: T[], key: (t: T) => string) => {
  const out = new Map<string, T[]>();
  for (const i of items) out.set(key(i), [...(out.get(key(i)) ?? []), i]);
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
};

export default function PaymentsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle title="Payment tables">
        By JDA, then project, then partner: what was sanctioned, invoiced and paid, and what remains. Paid is what CJI3
        shows; amounts are MYR.
      </PageTitle>
      <Suspense fallback={<Loading what="the payment table" />}>
        <PaymentTable searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function PaymentTable({ searchParams }: { searchParams: Search }) {
  await requireUser();
  const f = await searchParams;
  const jdaId = f.jda && isJdaId(f.jda) ? f.jda : JDAS[0].id;
  const jda = JDAS.find((j) => j.id === jdaId)!;
  const [{ rows: every, years }, projects] = await Promise.all([
    paymentRows({ jda: jdaId, year: f.year, byProject: true }),
    listProjects(jdaId),
  ]);
  // JDA > project > partner (owner, 2026-12-08): a tab per project, and under each project a table per partner
  const project = projects.find((p) => p.id === f.project);
  const rows = project ? every.filter((r) => r.projectId === project.id) : every;
  const total = sums(rows);
  const byProject = groupBy(rows, (r) => r.projectCode);
  const keep = (extra: Record<string, string>) =>
    new URLSearchParams({ ...(f.year ? { year: f.year } : {}), ...extra }).toString();
  const download = (format: string) => `/payments/export?${keep({ jda: jdaId, format })}`;

  return (
    <>
      <nav aria-label="JDA" className="mb-4 flex flex-wrap gap-2">
        {JDAS.map((j) => (
          <Link
            key={j.id}
            href={`/payments?${keep({ jda: j.id })}`}
            aria-current={j.id === jdaId ? "page" : undefined}
            className={cn(
              "rounded-md px-4 py-2 text-sm font-semibold",
              j.id === jdaId ? "bg-zinc-900 text-white" : "border bg-white text-zinc-700 hover:bg-zinc-100",
            )}
          >
            {j.name}
          </Link>
        ))}
      </nav>

      <nav aria-label="Project" className="mb-4 flex flex-wrap gap-2 border-b pb-3">
        {[{ id: "", name: "All projects" }, ...projects].map((p) => (
          <Link
            key={p.id || "all"}
            href={`/payments?${keep({ jda: jdaId, ...(p.id ? { project: p.id } : {}) })}`}
            aria-current={(project?.id ?? "") === p.id ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              (project?.id ?? "") === p.id
                ? "bg-teal-800 text-white"
                : "border bg-white text-zinc-700 hover:bg-zinc-100",
            )}
          >
            {p.name}
          </Link>
        ))}
      </nav>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <form className="!flex flex-wrap items-center gap-2" method="get">
          <input type="hidden" name="jda" value={jdaId} />
          {project && <input type="hidden" name="project" value={project.id} />}
          <select name="year" defaultValue={f.year ?? ""} className={`${select} !w-44`} aria-label="Year">
            <option value="">Every year</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <Button type="submit" variant="outline" size="sm">
            Show
          </Button>
        </form>
        <div className="flex gap-2">
          {/* plain links: a download, not a page */}
          <Button render={<a href={download("xlsx")} />} nativeButton={false} variant="outline" size="sm">
            Download Excel
          </Button>
          <Button render={<a href={download("csv")} />} nativeButton={false} variant="outline" size="sm">
            Download CSV
          </Button>
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure
          label={`${project ? `${jda.name} · ${project.name}` : jda.name}: PT amount w TAX`}
          value={ringgit(total.withTax)}
        />
        <Figure label="Total invoiced" value={ringgit(total.invoiced)} />
        <Figure
          label="Total paid (CJI3)"
          value={ringgit(total.paid)}
          tone={total.paid > total.withTax ? "bad" : "good"}
        />
        <Figure
          label="Remaining"
          value={ringgit(total.withTax - total.paid)}
          tone={total.withTax - total.paid < 0 ? "bad" : undefined}
        />
      </div>

      {!rows.length && (
        <p className="rounded-lg border bg-white p-6 text-sm text-zinc-600">
          Nothing sanctioned and nothing paid for {project ? `${jda.name} project ${project.name}` : jda.name}
          {f.year ? ` in ${f.year}` : ""} yet. Sanctioned amounts are added on Sanctioned amounts.
        </p>
      )}

      <div className="space-y-8">
        {byProject.map(([code, projectRows]) => {
          const p = sums(projectRows);
          return (
            <section key={code} aria-label={`Project ${code}`}>
              <h2 className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <span className="text-lg font-semibold">Project {code}</span>
                <span className="flex flex-wrap gap-x-5 text-xs font-normal text-zinc-600">
                  <span>
                    w TAX <b className="font-mono text-zinc-900">{fmt(p.withTax)}</b>
                  </span>
                  <span>
                    Invoiced <b className="font-mono text-zinc-900">{fmt(p.invoiced)}</b>
                  </span>
                  <span>
                    Paid <b className="font-mono text-emerald-800">{fmt(p.paid)}</b>
                  </span>
                  <span>
                    Remaining <b className="font-mono text-zinc-900">{fmt(p.withTax - p.paid)}</b>
                  </span>
                </span>
              </h2>
              <PartnerTables rows={projectRows} />
            </section>
          );
        })}
      </div>
    </>
  );
}

// A project's partners, one table each: a row per month.
function PartnerTables({ rows }: { rows: PaymentLine[] }) {
  return (
    <div className="space-y-5">
      {groupBy(rows, (r) => r.partner).map(([vendor, vendorRows]) => {
        const v = sums(vendorRows);
        return (
          <details key={vendor} open className="group rounded-lg border bg-white">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="text-zinc-400 transition-transform group-open:rotate-90">
                  ▶
                </span>
                <span className="text-base font-semibold text-zinc-900">{vendor}</span>
                <span className="text-xs text-zinc-500">
                  {vendorRows.length} month{vendorRows.length === 1 ? "" : "s"}
                </span>
              </span>
              <span className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-600">
                <span>
                  w TAX <b className="font-mono text-zinc-900">{fmt(v.withTax)}</b>
                </span>
                <span>
                  Invoiced <b className="font-mono text-zinc-900">{fmt(v.invoiced)}</b>
                </span>
                <span>
                  Paid <b className="font-mono text-emerald-800">{fmt(v.paid)}</b>
                </span>
                <span>
                  Remaining{" "}
                  <b className={cn("font-mono", v.withTax - v.paid < 0 ? "text-red-700" : "text-zinc-900")}>
                    {fmt(v.withTax - v.paid)}
                  </b>
                </span>
              </span>
            </summary>
            <div className="overflow-x-auto border-t">
              <table className="w-full min-w-[1000px] border-collapse text-sm">
                <thead>
                  <tr className="bg-zinc-50 text-left text-xs font-semibold text-zinc-600">
                    <th className="px-3 py-2">ID</th>
                    <th className="px-3 py-2">Month (PT)</th>
                    <th className="px-3 py-2">Partner</th>
                    <th className="px-3 py-2 text-right">PT Amount (MYR)</th>
                    <th className="px-3 py-2 text-right">PT Amount w TAX</th>
                    <th className="px-3 py-2 text-right">Total Amt Invoiced</th>
                    <th className="px-3 py-2 text-right">Total Amount Paid</th>
                    <th className="px-3 py-2 text-right">Remaining</th>
                    <th className="px-3 py-2">MVP</th>
                  </tr>
                </thead>
                <tbody>
                  {vendorRows.map((r) => {
                    const remaining = (r.sanctioned.length ? r.withTaxMinor : 0) - r.actualMinor;
                    const sanctionedId = r.sanctioned[0]?.id;
                    return (
                      <tr key={r.key} className="border-t border-zinc-100 align-top hover:bg-zinc-50">
                        <td className="px-3 py-2 font-medium whitespace-nowrap">
                          {sanctionedId ? (
                            <Link href={`/sanctioned/${sanctionedId}`} className="underline">
                              {r.id}
                            </Link>
                          ) : (
                            r.id
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{monthName(r.month)}</td>
                        <td className="px-3 py-2">{r.partner}</td>
                        <td className="px-3 py-2 text-right font-mono">
                          {r.sanctioned.length ? fmt(r.ptMyrMinor) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {r.sanctioned.length ? fmt(r.withTaxMinor) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{fmt(r.invoicedMinor)}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-800">{fmt(r.actualMinor)}</td>
                        <td className={cn("px-3 py-2 text-right font-mono", remaining < 0 && "text-red-700")}>
                          {fmt(remaining)}
                          {!r.sanctioned.length && (
                            <span className="block font-sans text-xs text-amber-800">nothing sanctioned</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-zinc-700">{r.mvp || <span className="text-zinc-400">—</span>}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-zinc-200 bg-zinc-50 font-semibold">
                    <td colSpan={3} className="px-3 py-2 text-xs text-zinc-700">
                      Total for {vendor}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{fmt(v.pt)}</td>
                    <td className="px-3 py-2 text-right font-mono">{fmt(v.withTax)}</td>
                    <td className="px-3 py-2 text-right font-mono">{fmt(v.invoiced)}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-800">{fmt(v.paid)}</td>
                    <td className={cn("px-3 py-2 text-right font-mono", v.withTax - v.paid < 0 && "text-red-700")}>
                      {fmt(v.withTax - v.paid)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </div>
  );
}
