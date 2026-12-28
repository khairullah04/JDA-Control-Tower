import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listImports, listLines } from "@/lib/data/cji3";
import { listRecords } from "@/lib/data/records";
import { GROUPS, lineMyr, MATCH_LABEL, type GroupId, type MatchState } from "@/lib/finance/cji3";
import { select } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL, totalOf, type Status } from "@/lib/finance/core";
import { money } from "@/lib/finance/money";
import { Figure, Loading, PageTitle } from "@/components/bits";
import { RunButton } from "@/components/run-button";
import { cn } from "@/lib/utils";
import { deleteUpload, matchAgain } from "./actions";
import { ConfirmAction } from "@/components/confirm-action";
import { LinesTable, type LineRow } from "./lines-table";
import { UploadForm } from "./upload-form";
import { WeeklyUpload } from "@/components/weekly-upload";

// CJI3: the payment evidence exported from SAP. Upload a file, see what each line became, match by hand
// the lines the rules could not place, and see every upload that was made.
// The filters (owner, 2026-11-19: "on the CJI3 page I'm going to need filters"), in the address so a
// filtered view can be shared or kept: what became of the line, project (CO Object Name), document type,
// posting dates, the upload it came in with, and a search over reference, invoice number, WBS and text.
type Search = Promise<{
  group?: string;
  show?: string;
  state?: string;
  project?: string;
  type?: string;
  from?: string;
  to?: string;
  upload?: string;
  q?: string;
}>;
const DONE: MatchState[] = ["paid", "linked", "manual"];
const MOST = 500; // lines shown at once

export default function Cji3Page({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle title="CJI3 payments">
        An invoice becomes Paid only here: when the CJI3 lines with its number add up to its taxed amount, to the sen,
        and it is approved. Upload each week&apos;s file (Markdown, or an export): each file holds only the new payments
        since the last one, and the same file cannot be uploaded twice.
      </PageTitle>
      <Suspense fallback={<Loading what="CJI3 lines" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  await requireUser();
  const f = await searchParams;
  const group: GroupId = f.group === "jda3" ? "jda3" : "jda12";
  const [lines, imports, records] = await Promise.all([listLines(group), listImports(group), listRecords("entry")]);
  const invoices = records.filter((i) => GROUPS[group].jdas.includes(i.jdaId));
  const numberOf = new Map(invoices.map((i) => [i.id, i.invoiceNo ?? ""]));
  const count = (...states: MatchState[]) => lines.filter((l) => states.includes(l.matchState)).length;
  // three tabs (owner, 2026-11-20): Paid (the line paid an invoice in full), Not paid yet (everything still
  // waiting: part payments, amounts to check, invoices not approved or not complete, no invoice), and All
  const paid = lines.filter((l) => DONE.includes(l.matchState));
  const todo = lines.filter((l) => !DONE.includes(l.matchState));
  const view: "paid" | "unpaid" | "all" = f.show === "paid" ? "paid" : f.show === "all" ? "all" : "unpaid";
  const all = view === "all";
  const inTab = view === "paid" ? paid : view === "all" ? lines : todo;
  // a chosen state is looked for among all lines (it may be one this tab leaves out)
  const q = (f.q ?? "").trim().toLowerCase();
  const filtering = !!(f.state || f.project || f.type || f.from || f.to || f.upload || q);
  const shown = (f.state ? lines : inTab).filter(
    (l) =>
      (!f.state || l.matchState === f.state) &&
      (!f.project || l.coObject === f.project) &&
      (!f.type || l.documentType === f.type) &&
      (!f.from || l.postingDate >= f.from) &&
      (!f.to || l.postingDate <= f.to) &&
      (!f.upload || l.importId === f.upload) &&
      (!q ||
        [l.reference, numberOf.get(l.invoiceId), l.wbs, l.coObject, l.headerText, l.remarks, l.userName]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
  const choices = (k: "coObject" | "documentType") =>
    [...new Set(lines.map((l) => String(l[k] ?? "")).filter(Boolean))].sort();
  const uploads = imports.filter((i) => i.status === "done");
  const rows: LineRow[] = shown.slice(0, MOST).map((l) => ({
    id: l.id,
    postingDate: l.postingDate,
    reference: l.reference,
    documentType: l.documentType,
    wbs: l.wbs,
    coObject: l.coObject,
    currency: l.currency,
    valueTranMinor: l.valueTranMinor,
    myrMinor: lineMyr(l),
    matchState: l.matchState,
    invoiceId: l.invoiceId,
    invoiceNo: numberOf.get(l.invoiceId) ?? "",
    candidateIds: l.candidateIds ?? [],
  }));
  // what a line can be matched to by hand: approved invoices first (the only ones a line can pay)
  const options = invoices
    .filter((i) => i.status !== "rejected")
    .sort(
      (a, b) =>
        Number(b.status === "approved") - Number(a.status === "approved") ||
        String(a.invoiceNo).localeCompare(String(b.invoiceNo)),
    )
    .map((i) => ({
      id: i.id,
      label: `${i.invoiceNo || "(no number)"} · ${i.projectCode} · ${i.partner} · ${money(totalOf(i).minor, totalOf(i).currency)} · ${STATUS_LABEL[i.status as Status] ?? ""}`,
    }));
  const tab = (active: boolean) =>
    cn(
      "rounded-md px-3 py-1.5 text-sm",
      active ? "bg-zinc-900 text-white" : "border bg-white text-zinc-700 hover:bg-zinc-100",
    );
  return (
    <>
      <nav aria-label="CJI3 file" className="mb-6 flex gap-2">
        {(Object.keys(GROUPS) as GroupId[]).map((g) => (
          <Link
            key={g}
            href={`/cji3?group=${g}`}
            aria-current={g === group ? "page" : undefined}
            className={tab(g === group)}
          >
            {GROUPS[g].label}
          </Link>
        ))}
      </nav>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Lines in" value={lines.length} />
        <Figure label="Paid an invoice" value={count(...DONE)} tone="good" />
        <Figure label="Waiting (approval, part paid)" value={count("not_approved", "part_paid", "incomplete")} />
        <Figure
          label="To check or match"
          value={count("amount_differs", "vendor_differs", "none", "ambiguous")}
          tone={count("amount_differs", "vendor_differs", "none", "ambiguous") ? "bad" : undefined}
        />
      </div>

      <section id="upload" className="mb-8 scroll-mt-24 rounded-lg border bg-white p-4">
        <h2 className="mb-3 font-semibold">Upload</h2>
        <WeeklyUpload
          what={`CJI3 file for ${GROUPS[group].label}`}
          last={imports.find((i) => i.status === "done")?.at}
        />
        <UploadForm key={group} group={group} label={GROUPS[group].label} />
      </section>

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="mr-2 font-semibold">Lines</h2>
            {(
              [
                ["paid", "Paid", paid.length],
                ["unpaid", "Not paid yet", todo.length],
                ["all", "All", lines.length],
              ] as const
            ).map(([key, label, n]) => (
              <Link
                key={key}
                href={`/cji3?group=${group}${key === "unpaid" ? "" : `&show=${key}`}`}
                aria-current={view === key ? "true" : undefined}
                className={tab(view === key)}
              >
                {label} ({n})
              </Link>
            ))}
          </div>
          <RunButton label="Match again" run={matchAgain.bind(null, group)} />
        </div>
        <form method="get" className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border bg-white p-3">
          <input type="hidden" name="group" value={group} />
          {view !== "unpaid" && <input type="hidden" name="show" value={view} />}
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            What became of it
            <select name="state" defaultValue={f.state ?? ""} className={`${select} !w-52`}>
              <option value="">Any</option>
              {(Object.keys(MATCH_LABEL) as MatchState[]).map((m) => (
                <option key={m} value={m}>
                  {MATCH_LABEL[m].split(":")[0]}
                </option>
              ))}
            </select>
          </label>
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            Project
            <select name="project" defaultValue={f.project ?? ""} className={`${select} !w-28`}>
              <option value="">All</option>
              {choices("coObject").map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            Type
            <select name="type" defaultValue={f.type ?? ""} className={`${select} !w-48`}>
              <option value="">All</option>
              {choices("documentType").map((t) => (
                <option key={t} value={t}>
                  {t === "KR" ? "KR (payment)" : t === "SA" ? "SA (accrual / journal)" : t}
                </option>
              ))}
            </select>
          </label>
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            Posted from
            <input type="date" name="from" defaultValue={f.from ?? ""} className={`${select} !w-40`} />
          </label>
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            Posted to
            <input type="date" name="to" defaultValue={f.to ?? ""} className={`${select} !w-40`} />
          </label>
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            Upload
            <select name="upload" defaultValue={f.upload ?? ""} className={`${select} !w-56`}>
              <option value="">All uploads</option>
              {uploads.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.at.slice(0, 10)} · {i.fileName}
                </option>
              ))}
            </select>
          </label>
          <label className="!grid !gap-1 !text-xs text-zinc-600">
            Search
            <input
              name="q"
              defaultValue={f.q ?? ""}
              placeholder="Reference, invoice, WBS, text"
              className={`${select} !w-60`}
            />
          </label>
          <Button type="submit" variant="outline" size="sm" className="h-9">
            Apply filters
          </Button>
          {filtering && (
            <Link
              href={`/cji3?group=${group}${view === "unpaid" ? "" : `&show=${view}`}`}
              className="pb-2 text-sm underline"
            >
              Clear filters
            </Link>
          )}
        </form>
        {filtering && (
          <p className="mb-2 text-sm text-zinc-600">
            {shown.length} {shown.length === 1 ? "line matches" : "lines match"} the filters
            {f.state ? " (among all lines)" : all ? "" : view === "paid" ? " (in Paid)" : " (in Not paid yet)"}.
          </p>
        )}
        {rows.length ? (
          <>
            <LinesTable rows={rows} invoices={options} />
            {shown.length > MOST && (
              <p className="mt-2 text-sm text-zinc-600">
                Showing the newest {MOST} of {shown.length} lines.
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-zinc-600">
            {filtering
              ? "No line matches these filters."
              : lines.length
                ? view === "paid"
                  ? "No line has paid an invoice yet."
                  : "Nothing waiting: every line has paid an invoice."
                : `No CJI3 file has been uploaded for ${GROUPS[group].label} yet.`}
          </p>
        )}
        <p className="mt-2 max-w-3xl text-sm text-zinc-600">
          Each upload matches every line still waiting. Match again does the same at any time: use it after entering,
          completing or approving invoices. A line is matched by its Reference (the invoice number); when the amounts do
          not agree, open the invoice to check and confirm.
        </p>
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Uploads</h2>
        {imports.length ? (
          <ul className="divide-y rounded-lg border bg-white text-sm">
            {imports.slice(0, 30).map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-2">
                <span>
                  {i.at.slice(0, 16).replace("T", " ")} · {i.fileName} · {i.by}
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  <span
                    className={cn(
                      i.status === "failed" && "text-red-800",
                      i.status === "running" && "text-amber-800",
                      i.status === "deleted" && "text-zinc-500 line-through",
                    )}
                  >
                    {i.status === "done" || i.status === "deleted"
                      ? `${i.added} new payment line${i.added === 1 ? "" : "s"}${i.updated ? `, ${i.updated} changed` : ""}${i.malformed ? `, ${i.malformed} unreadable` : ""}`
                      : i.status === "failed"
                        ? `Failed: ${i.error ?? "no reason recorded"}. Please upload the file again: it is safe to repeat.`
                        : "Running… if this remains, please upload the file again: it is safe to repeat."}
                  </span>
                  {i.status === "deleted" ? (
                    <span className="text-zinc-600">
                      Deleted{" "}
                      {String(i.deletedAt ?? "")
                        .slice(0, 16)
                        .replace("T", " ")}{" "}
                      by {i.deletedBy}: {i.removed ?? 0} line{i.removed === 1 ? "" : "s"} removed
                    </span>
                  ) : (
                    i.status !== "running" && (
                      <ConfirmAction
                        label="Delete"
                        title={`Delete the upload "${i.fileName}"?`}
                        description="The CJI3 lines this upload added are removed. Any invoice those lines had marked Paid goes back to Approved, unless its other lines still pay it. Changes this upload made to lines that were already there are not undone. The upload stays in this list, marked deleted, and the audit log records it."
                        run={deleteUpload.bind(null, i.id)}
                        variant="destructive"
                      />
                    )
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-600">None yet.</p>
        )}
      </section>
    </>
  );
}
