import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { listRecords } from "@/lib/data/records";
import { listLines } from "@/lib/data/cji3";
import { GROUPS, lineMyr, type GroupId } from "@/lib/finance/cji3";
import { cn } from "@/lib/utils";
import { STATUSES, STATUS_LABEL, totalOf, type Status } from "@/lib/finance/core";
import { fmt, money } from "@/lib/finance/money";
import { STAGE_LABEL, stageOf } from "@/lib/finance/workflow";
import { JDAS } from "@/lib/jdas";
import { Loading, PageTitle } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { InvoiceTable, type InvoiceRow } from "./invoice-table";

// Every invoice, whatever became of it, newest change first. Filters live in the address, so a filtered
// list can be bookmarked or shared.
type Search = Promise<{
  jda?: string;
  partner?: string;
  status?: string;
  q?: string;
  deleted?: string;
  show?: string;
}>;
// "2026-09" -> "Sep 2026" (fixed names: the date library's British setting writes "Sept")
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (m: string) =>
  /^\d{4}-\d{2}$/.test(m) ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : m;
const select = "h-9 rounded-md border bg-white px-3 text-sm";

export default function InvoicesPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageTitle
        title="Invoices"
        actions={
          <Button render={<Link href="/invoices/new" />} nativeButton={false}>
            New invoice
          </Button>
        }
      >
        Pending → Approved (by hand) → Paid (only when CJI3 shows the payment). Tick Pending invoices to approve or
        reject several at once. Amounts stay in their own currency; MYR is what CJI3 paid.
      </PageTitle>
      <Suspense fallback={<Loading what="invoices" />}>
        <List searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function List({ searchParams }: { searchParams: Search }) {
  await requireUser();
  const f = await searchParams;
  const [all, ...lineSets] = await Promise.all([
    listRecords("entry", { jdaId: f.jda || undefined, deleted: f.deleted === "1" }),
    ...(Object.keys(GROUPS) as GroupId[]).map((g) => listLines(g)),
  ]);
  // what CJI3 has paid so far on each invoice: its matched lines, in MYR with tax (owner, 2026-11-20: the
  // invoice list shows the payment, part payments included)
  const paidSoFar = new Map<string, number>();
  for (const l of lineSets.flat())
    if (l.invoiceId) paidSoFar.set(l.invoiceId, (paidSoFar.get(l.invoiceId) ?? 0) + (lineMyr(l) ?? 0));
  // three tabs, like the CJI3 page: Paid, Not paid yet (Pending or Approved), All
  const view: "paid" | "unpaid" | "all" = f.show === "paid" ? "paid" : f.show === "unpaid" ? "unpaid" : "all";
  const isPaid = (i: (typeof all)[number]) => i.status === "paid";
  const notPaid = (i: (typeof all)[number]) => i.status === "pending" || i.status === "approved";
  const counts = { paid: all.filter(isPaid).length, unpaid: all.filter(notPaid).length, all: all.length };
  const partners = [...new Set(all.map((i) => i.partner))].sort();
  const q = (f.q ?? "").toLowerCase();
  const shown = all
    .filter((i) => (view === "paid" ? isPaid(i) : view === "unpaid" ? notPaid(i) : true))
    .filter((i) => (!f.partner || i.partner === f.partner) && (!f.status || i.status === f.status))
    .filter(
      (i) => !q || [i.invoiceNo, i.partner, i.vendor, i.description, i.projectCode].join(" ").toLowerCase().includes(q),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // a row as the table shows it: amounts in the invoice's own currency; MYR only for what CJI3 paid
  const row = (i: (typeof all)[number]): InvoiceRow => {
    const total = totalOf(i);
    const soFar = paidSoFar.get(i.id) ?? 0;
    const proofs = Array.isArray(i.proofs) ? (i.proofs as { label?: string; url?: string }[]) : [];
    const documents = [
      ...proofs.filter((p) => p.url).map((p) => ({ label: String(p.label ?? ""), url: String(p.url) })),
      ...(i.fileUrl && !proofs.some((p) => p.url === i.fileUrl) ? [{ label: "Invoice", url: String(i.fileUrl) }] : []),
    ].filter((d) => /^https?:\/\//i.test(d.url));
    const mine = total.currency === "MYR";
    return {
      id: i.id,
      invoiceNo: i.invoiceNo ?? "",
      incomplete: !!i.missing?.length,
      date: i.documentDate ?? "",
      jda: i.jdaName,
      project: i.projectCode,
      partner: i.partner,
      amount: money(i.netMinor, i.currency),
      withTax: money(total.minor, total.currency),
      status: i.status as Status,
      stage: STAGE_LABEL[stageOf(i)],
      documents,
      paid:
        i.status === "paid"
          ? {
              tone: "paid",
              text: fmt(typeof i.paidMinor === "number" ? i.paidMinor : i.grossMyrMinor),
              sub: i.paidMonth ? monthName(String(i.paidMonth)) : "",
            }
          : soFar
            ? {
                tone: "part",
                text: fmt(soFar),
                sub: !mine
                  ? "paid so far"
                  : `of ${fmt(total.minor)} ${
                      soFar < total.minor
                        ? "(part paid)"
                        : soFar > total.minor
                          ? "(more than the invoice: check)"
                          : "(waiting for approval)"
                    }`,
              }
            : { tone: "none", text: "", sub: "" },
      choosable: f.deleted !== "1" && i.status === "pending" && !i.missing?.length,
    };
  };
  return (
    <>
      <nav aria-label="Paid or not" className="mb-3 flex gap-2">
        {(
          [
            ["paid", "Paid"],
            ["unpaid", "Not paid yet"],
            ["all", "All"],
          ] as const
        ).map(([key, label]) => {
          const keep = new URLSearchParams(
            Object.entries({ jda: f.jda, partner: f.partner, status: f.status, q: f.q, deleted: f.deleted }).filter(
              (e): e is [string, string] => !!e[1],
            ),
          );
          if (key !== "all") keep.set("show", key);
          return (
            <Link
              key={key}
              href={`/invoices${keep.size ? `?${keep}` : ""}`}
              aria-current={view === key ? "true" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm",
                view === key ? "bg-zinc-900 text-white" : "border bg-white text-zinc-700 hover:bg-zinc-100",
              )}
            >
              {label} ({counts[key]})
            </Link>
          );
        })}
      </nav>
      <form className="mb-4 flex flex-wrap items-center gap-2" method="get">
        {view !== "all" && <input type="hidden" name="show" value={view} />}
        <select name="jda" defaultValue={f.jda ?? ""} className={select} aria-label="JDA">
          <option value="">All JDAs</option>
          {JDAS.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
        <select name="partner" defaultValue={f.partner ?? ""} className={select} aria-label="Partner">
          <option value="">All partners</option>
          {partners.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select name="status" defaultValue={f.status ?? ""} className={select} aria-label="Status">
          <option value="">Every status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <input
          name="q"
          defaultValue={f.q ?? ""}
          placeholder="Search number, partner, description"
          className={`${select} min-w-64`}
        />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" name="deleted" value="1" defaultChecked={f.deleted === "1"} /> Deleted
        </label>
        <Button type="submit" variant="outline" size="sm">
          Show
        </Button>
      </form>
      <InvoiceTable
        rows={shown.map(row)}
        empty={all.length ? "No invoices match these filters." : "No invoices yet."}
      />
      <p className="mt-2 text-sm text-zinc-600">
        {shown.length} invoice{shown.length === 1 ? "" : "s"} · paid{" "}
        {fmt(
          shown
            .filter((i) => i.status === "paid")
            .reduce((t, i) => t + (typeof i.paidMinor === "number" ? i.paidMinor : i.grossMyrMinor), 0),
        )}{" "}
        MYR
      </p>
    </>
  );
}
