import Link from "next/link";
import { Suspense } from "react";
import { listDirect, mailer, microsoftSignIn } from "@/lib/adapters";
import { requireUser } from "@/lib/auth/session";
import { approvalRecipients, listView, refreshListPull, syncListToTracker } from "@/lib/data/list";
import { fmt, money } from "@/lib/finance/money";
import { STAGE_LABEL } from "@/lib/finance/workflow";
import { JDAS, isJdaId } from "@/lib/jdas";
import { Loading, PageTitle } from "@/components/bits";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { RunButton } from "@/components/run-button";
import { deleteListFile, refreshList } from "./actions";
import { ConfirmAction } from "@/components/confirm-action";
import { listFileLastDay } from "@/lib/finance/list";
import { MarkSent } from "./mark-sent";
import { MicrosoftSignIn } from "./microsoft-sign-in";
import { WeeklyUpload } from "@/components/weekly-upload";
import { ReadForm } from "./read-form";
import { RequestForm, type RequestRow } from "./request-form";
import { VerifyForm, type IncompleteRow } from "./verify-form";

// Approvals: invoices waiting in the company's Microsoft List, before approval. The List is read where it
// lives (Microsoft Graph) each time this page is opened (owner, 2026-11-18); an export can be uploaded
// instead, as a backup. Then choose a JDA's invoices and write the email asking the Project Lead to
// approve them.
type Search = Promise<{ jda?: string; view?: string; added?: string }>;
const when = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

export default function ListPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle title="Approvals">
        Invoices waiting for approval, from this week&apos;s List file. Choose a JDA&apos;s invoices and write the email
        asking the Project Lead to approve them. Approving itself is done on the invoice, by hand.
      </PageTitle>
      <Suspense fallback={<Loading what="the List" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  const f = await searchParams;
  const jdaId = f.jda && isJdaId(f.jda) ? f.jda : JDAS[0].id;
  const jda = JDAS.find((j) => j.id === jdaId)!;
  const view = f.view === "incomplete" ? "incomplete" : "ready";
  // the List itself, read now (unless it was read in the last minute); null while it cannot be: IT's set-up
  // is missing, or (LIST_SOURCE=signin) this person has not signed in to Microsoft yet
  const signIn = microsoftSignIn();
  const me = signIn ? await signIn.status(user.email) : null;
  const direct = signIn && me?.state !== "in" ? null : listDirect(user.email);
  const refreshed = direct ? await refreshListPull(direct, user.email) : null;
  const sendsItself = mailer().name === "graph";
  // anything complete in the List goes into the tracker by itself (owner, 2026-12-08: no button for it)
  if (!refreshed?.read) await syncListToTracker(user.email, [jdaId]);
  const [{ pull, summary, rows, emails, projects }, recipients] = await Promise.all([
    listView(jdaId),
    approvalRecipients(jdaId, user.email),
  ]);
  const table: RequestRow[] = rows.map(({ item, cannot, invoices, emailedAt, writtenAt }) => {
    const first = invoices[0];
    return {
      key: item.key,
      invoiceNo: item.invoiceNo,
      partner: item.partner,
      amount:
        (item.amountMinor == null ? item.amountText : money(item.amountMinor, item.currency || "MYR")) +
        (item.withTaxMinor != null ? ` · with tax ${money(item.withTaxMinor, item.currency || "MYR")}` : ""),
      description: item.description,
      proofs: item.proofs,
      missing: item.missing,
      cannot,
      invoiceId: first?.id ?? "",
      status: first?.status,
      stage: first ? STAGE_LABEL[first.stage] : "",
      incomplete: invoices.some((i) => i.incomplete),
      settled: invoices.length > 0 && invoices.every((i) => i.status !== "pending"),
      emailed: when(emailedAt),
      written: when(writtenAt),
    };
  });
  const ready = table.filter((r, i) => rows[i].ready);
  // incomplete: waiting outside the tracker until completed here and verified; or (older) in it, still to complete
  const DELETED = "Deleted in Invoices (restore it there to email it)";
  const waiting = rows.filter((r) => !r.ready && !r.invoices.length && !r.cannot.includes(DELETED));
  const deletedThere = rows.filter((r) => r.cannot.includes(DELETED)).map((r) => r.item.invoiceNo);
  const inTracker = table.filter((r, i) => !rows[i].ready && rows[i].invoices.length);
  const incompleteCount = waiting.length + inTracker.length + deletedThere.length;
  const toFix: IncompleteRow[] = waiting.map(({ item, cannot }) => ({
    key: item.key,
    invoiceNo: item.invoiceNo,
    partner: item.partner,
    project: item.project ?? "",
    invoiceDate: item.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(item.invoiceDate) ? item.invoiceDate : "",
    amount: item.amountMinor == null ? item.amountText : fmt(item.amountMinor, item.currency || "MYR"),
    amountWithTax:
      item.withTaxText === undefined
        ? null
        : item.withTaxMinor == null
          ? item.withTaxText
          : fmt(item.withTaxMinor, item.currency || "MYR"),
    currency: item.currency,
    description: item.description,
    proofs: item.proofs.map((p) => (p.label ? `${p.label} | ${p.url}` : p.url)).join("\n"),
    missing: cannot,
  }));
  const tab = (active: boolean) =>
    cn(
      "rounded-md px-3 py-1.5 text-sm",
      active ? "bg-zinc-900 text-white" : "border bg-white text-zinc-700 hover:bg-zinc-100",
    );
  return (
    <>
      <section className="mb-8 rounded-lg border bg-white p-4">
        <h2 className="mb-1 font-semibold">{direct || me ? "1. The Microsoft List" : "1. This week's List file"}</h2>
        <p className="mb-3 text-sm text-zinc-600">
          {pull
            ? `Last read ${when(pull.at)} at ${pull.at.slice(11, 16)} UTC ${pull.source === "graph" ? "from the List" : `from a file${pull.fileName ? ` (${pull.fileName})` : ""}`}: ${summary.total} invoice${summary.total === 1 ? "" : "s"}.`
            : "The List has not been read yet."}
          {summary.unplaced > 0 && (
            <span className="text-amber-800">
              {" "}
              {summary.unplaced} could not be placed: the JDA column must say JDA 1, JDA 2 or JDA 3.
            </span>
          )}
        </p>
        {pull?.source === "file" && (
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-zinc-600">
            <span>
              This file is kept until the end of Sunday, {listFileLastDay(pull.at)}, or until a new file replaces it.
            </span>
            <ConfirmAction
              label="Delete this file"
              title="Delete this week's List file?"
              description="The table of invoices below will be emptied until a new file is uploaded. Invoices already taken into the tracker, and approval requests already written, are kept."
              run={deleteListFile}
              variant="destructive"
            />
          </div>
        )}
        {refreshed?.problem && (
          <p
            role="alert"
            className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            The List could not be read just now: {refreshed.problem}
            {pull ? " The last reading is shown below." : ""}
          </p>
        )}
        {me && (
          <MicrosoftSignIn
            account={me.state === "in" ? me.account : undefined}
            waiting={me.state === "waiting" ? me : undefined}
          />
        )}
        {direct ? (
          <>
            <ReadForm mode="direct" />
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium text-zinc-700">Upload an export instead</summary>
              <div className="mt-3">
                <ReadForm mode="file" />
              </div>
            </details>
          </>
        ) : me ? (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm font-medium text-zinc-700">Upload an export instead</summary>
            <div className="mt-3">
              <ReadForm mode="file" />
            </div>
          </details>
        ) : (
          <>
            <WeeklyUpload what="List file" last={pull?.source === "file" ? pull.at : null} quiet />
            <ReadForm mode="file" />
          </>
        )}
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">2. Write the approval request</h2>
        {/* Refresh reads the List where it lives; with weekly files, uploading the new file is the refresh */}
        {(direct || me) && <RunButton label="Refresh" run={refreshList} />}
      </div>
      <nav aria-label="JDA" className="mb-4 flex gap-2">
        {JDAS.map((j) => (
          <Link
            key={j.id}
            href={`/list?jda=${j.id}&view=${view}`}
            aria-current={j.id === jdaId ? "page" : undefined}
            className={tab(j.id === jdaId)}
          >
            {j.name} ({summary.perJda[j.id] ?? 0})
          </Link>
        ))}
      </nav>
      <nav aria-label="Ready or incomplete" className="mb-4 flex gap-2 border-b pb-3">
        <Link
          href={`/list?jda=${jdaId}&view=ready`}
          aria-current={view === "ready" ? "page" : undefined}
          className={tab(view === "ready")}
        >
          Ready ({ready.length})
        </Link>
        <Link
          href={`/list?jda=${jdaId}&view=incomplete`}
          aria-current={view === "incomplete" ? "page" : undefined}
          className={tab(view === "incomplete")}
        >
          Incomplete ({incompleteCount})
        </Link>
      </nav>
      <section className="mb-10">
        {!table.length ? (
          <p className="text-sm text-zinc-600">
            {pull ? `The List has no invoices for ${jda.name}.` : "Read the List first."}
          </p>
        ) : view === "ready" ? (
          <>
            {f.added && ready.some((r) => r.invoiceNo === f.added) && (
              <p
                role="status"
                className="mb-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
              >
                {f.added} is complete and now in the tracker. It is in the list below, ready to be emailed.
              </p>
            )}
            {ready.length ? (
              <RequestForm
                key={`${jdaId}-${pull?.at}`}
                jdaId={jdaId}
                rows={ready}
                defaults={recipients}
                sendsItself={sendsItself}
              />
            ) : (
              <p className="text-sm text-zinc-600">
                No invoice of {jda.name} is ready yet. See the Incomplete tab for what is missing.
              </p>
            )}
          </>
        ) : incompleteCount ? (
          <div className="space-y-4">
            <p className="text-sm text-zinc-600">
              These are not in the tracker yet. Fill in what is missing and press Verify: once complete, the invoice
              goes into the tracker and appears on the Ready tab. (What you fill in here is not written back to the
              Microsoft List: correct the List too.)
            </p>
            {toFix.map((r) => (
              <VerifyForm key={`${r.key}-${pull?.at}`} jdaId={jdaId} row={r} projects={projects.map((p) => p.name)} />
            ))}
            {!!inTracker.length && <InTrackerTable rows={inTracker} />}
            {!!deletedThere.length && (
              <p className="text-sm text-zinc-600">
                Deleted in Invoices, so not taken in again: {deletedThere.join(", ")}. Restore it there to email it.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-zinc-600">Nothing is incomplete for {jda.name}.</p>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Approval requests for {jda.name}</h2>
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Written</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Invoices</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {emails.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap">
                    {when(m.at)}
                    <span className="block text-xs text-zinc-500">{m.by}</span>
                  </TableCell>
                  <TableCell className="max-w-72 whitespace-normal">{m.subject}</TableCell>
                  <TableCell>{m.to || "(nobody yet)"}</TableCell>
                  <TableCell className="max-w-64 whitespace-normal">
                    {[...new Set(m.invoices.map((i) => i.invoiceNo))].join(", ")}
                  </TableCell>
                  <TableCell>
                    {m.sentAt ? (
                      <span className="text-emerald-700">Sent {when(m.sentAt)}</span>
                    ) : (
                      <span className="text-amber-800">Not yet</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-3">
                      <a href={`/list/email/${m.id}`} className="text-sm underline">
                        Download for Outlook
                      </a>
                      <MarkSent emailId={m.id} sent={!!m.sentAt} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!emails.length && (
                <TableRow>
                  <TableCell colSpan={6} className="text-sm text-zinc-600">
                    No approval requests written yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </>
  );
}

// Incomplete invoices already in the tracker (taken in before 2026-12-08, or deleted there): completed there.
function InTrackerTable({ rows }: { rows: RequestRow[] }) {
  return (
    <div className="rounded-lg border bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            <TableHead>Partner</TableHead>
            <TableHead>Missing</TableHead>
            <TableHead>What to do</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="font-medium">
                <Link href={`/invoices/${r.invoiceId}`} className="underline">
                  {r.invoiceNo}
                </Link>
              </TableCell>
              <TableCell>{r.partner}</TableCell>
              <TableCell className="max-w-96 whitespace-normal text-red-800">{r.cannot.join("; ")}</TableCell>
              <TableCell>
                <Link href={`/invoices/${r.invoiceId}#edit`} className="font-medium underline">
                  Complete it
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
