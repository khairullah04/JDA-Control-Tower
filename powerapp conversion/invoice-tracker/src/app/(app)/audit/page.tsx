import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listAudit } from "@/lib/data/audit";
import { JDAS } from "@/lib/jdas";
import { Loading, PageTitle } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { actionLabel, ChangesTable, when } from "@/components/history";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// Every change, newest first: who did what to which record, and what changed. Written by the server in
// the same step as the change itself, so nothing changes without a line here.
type Search = Promise<{ jda?: string; kind?: string; q?: string }>;
const select = "h-9 rounded-md border bg-white px-3 text-sm";
const KINDS: Record<string, string> = {
  entry: "Invoices",
  sanctioned: "Sanctioned amounts",
  cji3: "CJI3 lines",
  project: "Projects",
  settings: "Settings",
  email: "Emails",
  list: "Microsoft List",
  progress: "Progress",
  site: "Public site",
};
const MOST = 500;

export default function AuditPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle title="Audit log">
        Every change to invoices, sanctioned amounts, CJI3 lines, projects, settings and progress reports, and every
        email written.
      </PageTitle>
      <Suspense fallback={<Loading what="the audit log" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  await requireUser();
  const f = await searchParams;
  const q = (f.q ?? "").toLowerCase();
  const all = await listAudit({ jdaId: f.jda || undefined, limit: MOST });
  const shown = all
    .filter((a) => !f.kind || a.kind === f.kind)
    .filter(
      (a) =>
        !q ||
        [a.by, a.ref, a.action, ...a.changes.flatMap((c) => [c.field, c.old, c.new])]
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
  const link = (a: (typeof all)[number]) =>
    a.kind === "entry" ? `/invoices/${a.entityId}` : a.kind === "sanctioned" ? `/sanctioned/${a.entityId}` : "";
  return (
    <>
      <form className="mb-4 flex flex-wrap items-center gap-2" method="get">
        <select name="jda" defaultValue={f.jda ?? ""} className={select} aria-label="JDA">
          <option value="">All JDAs</option>
          {JDAS.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
        <select name="kind" defaultValue={f.kind ?? ""} className={select} aria-label="Kind of record">
          <option value="">Everything</option>
          {Object.entries(KINDS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <input
          name="q"
          defaultValue={f.q ?? ""}
          placeholder="Search person, record, change"
          className={`${select} min-w-64`}
        />
        <Button type="submit" variant="outline" size="sm">
          Show
        </Button>
      </form>
      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When (UTC)</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>Record</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Changes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((a, i) => (
              <TableRow key={i}>
                <TableCell className="whitespace-nowrap">{when(a.at)}</TableCell>
                <TableCell>{a.by}</TableCell>
                <TableCell>
                  {link(a) ? (
                    <Link href={link(a)} className="underline">
                      {a.ref}
                    </Link>
                  ) : (
                    a.ref
                  )}
                </TableCell>
                <TableCell>{actionLabel(a.action)}</TableCell>
                <TableCell className="max-w-xl whitespace-normal">
                  <ChangesTable changes={a.changes} created={a.action === "create"} />
                </TableCell>
              </TableRow>
            ))}
            {!shown.length && (
              <TableRow>
                <TableCell colSpan={5} className="text-sm text-zinc-600">
                  {all.length ? "Nothing matches these filters." : "Nothing has been changed yet."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {all.length >= MOST && (
        <p className="mt-2 text-sm text-zinc-600">Showing the newest {MOST} lines. Choose a JDA to see further back.</p>
      )}
    </>
  );
}
