"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ActionResult } from "@/lib/actions";
import { StatusBadge } from "@/components/bits";
import { ConfirmAction } from "@/components/confirm-action";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Status } from "@/lib/finance/core";
import { moveInvoices } from "./actions";

/** One invoice as the list shows it (plain values only: this crosses to the browser). */
export type InvoiceRow = {
  id: string;
  invoiceNo: string;
  incomplete: boolean;
  date: string;
  jda: string;
  project: string;
  partner: string;
  amount: string; // before tax, in its own currency
  withTax: string; // with tax, in its own currency (MYR only once CJI3 pays it)
  status: Status;
  stage: string;
  documents: { label: string; url: string }[];
  paid: { tone: "paid" | "part" | "none"; text: string; sub: string };
  choosable: boolean; // Pending and complete: can be approved or rejected
};

// The invoice list, with a box on each Pending invoice and Approve / Reject at the bottom right for all the
// chosen ones at once (owner, 2026-12-08).
export function InvoiceTable({ rows, empty }: { rows: InvoiceRow[]; empty: string }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState<ActionResult>({});
  const can = rows.filter((r) => r.choosable);
  const ids = can.filter((r) => chosen.has(r.id)).map((r) => r.id);
  const toggle = (id: string, on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const run = (to: "to_be_paid" | "rejected") => async (note: string) => {
    const out = await moveInvoices(ids, to, note);
    setSaid(out);
    if (!out.error) {
      setChosen(new Set());
      router.refresh();
    }
    return out;
  };
  return (
    <>
      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <input
                  type="checkbox"
                  aria-label="Choose every Pending invoice shown"
                  disabled={!can.length}
                  checked={can.length > 0 && can.every((r) => chosen.has(r.id))}
                  onChange={(e) => setChosen(new Set(e.target.checked ? can.map((r) => r.id) : []))}
                />
              </TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>JDA</TableHead>
              <TableHead>Project</TableHead>
              <TableHead>Partner</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">With tax</TableHead>
              <TableHead>Documents</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Paid (CJI3, MYR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((i) => (
              <TableRow key={i.id} className={chosen.has(i.id) ? "bg-teal-50 hover:bg-teal-50" : undefined}>
                <TableCell>
                  {i.choosable && (
                    <input
                      type="checkbox"
                      aria-label={`Choose invoice ${i.invoiceNo || "(no number)"}`}
                      checked={chosen.has(i.id)}
                      onChange={(e) => toggle(i.id, e.target.checked)}
                    />
                  )}
                </TableCell>
                <TableCell>
                  <Link href={`/invoices/${i.id}`} className="font-medium underline">
                    {i.invoiceNo || "(no number)"}
                  </Link>
                  {i.incomplete && <span className="ml-2 text-xs text-amber-800">Incomplete</span>}
                </TableCell>
                <TableCell>{i.date}</TableCell>
                <TableCell>{i.jda}</TableCell>
                <TableCell>{i.project}</TableCell>
                <TableCell>{i.partner}</TableCell>
                <TableCell className="text-right font-mono whitespace-nowrap">{i.amount}</TableCell>
                <TableCell className="text-right font-mono whitespace-nowrap">{i.withTax}</TableCell>
                <TableCell>
                  {i.documents.length ? (
                    i.documents.map((d, n) => (
                      <a
                        key={d.url}
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mr-2 block underline"
                      >
                        {d.label || `Document ${n + 1}`}
                      </a>
                    ))
                  ) : (
                    <span className="text-zinc-400">None</span>
                  )}
                </TableCell>
                <TableCell>
                  <StatusBadge status={i.status} title={i.stage} />
                  <span className="ml-2 text-xs text-zinc-500">{i.stage}</span>
                </TableCell>
                <TableCell className="text-right font-mono whitespace-nowrap">
                  {i.paid.tone === "none" ? (
                    <span className="text-zinc-400">—</span>
                  ) : (
                    <span className={i.paid.tone === "paid" ? "text-emerald-800" : "text-amber-800"}>
                      {i.paid.text}
                      {i.paid.sub && <span className="block text-xs">{i.paid.sub}</span>}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={11} className="text-sm text-zinc-600">
                  {empty}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {(ids.length > 0 || said.ok || said.error) && (
        <div
          role="region"
          aria-label="Approve or reject the chosen invoices"
          className="fixed right-6 bottom-6 z-40 max-w-md rounded-lg border bg-white p-4 shadow-lg"
        >
          {(said.ok || said.error) && (
            <p
              role={said.error ? "alert" : "status"}
              className={`mb-2 text-sm ${said.error ? "text-red-800" : "text-emerald-800"}`}
            >
              {said.ok ?? said.error}
              {!!said.details?.length && ` ${said.details.join("; ")}`}
            </p>
          )}
          {ids.length > 0 ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="mr-auto text-sm font-medium">{ids.length} chosen</span>
              <ConfirmAction
                label="Reject"
                title={`Reject ${ids.length} invoice${ids.length === 1 ? "" : "s"}`}
                description="They are archived as Rejected (they can be restored). Please say why."
                note="required"
                variant="destructive"
                run={run("rejected")}
              />
              <ConfirmAction
                label="Approve"
                title={`Approve ${ids.length} invoice${ids.length === 1 ? "" : "s"}`}
                description="They become Approved (To Be Paid). A CJI3 line already waiting pays its invoice at once."
                note="optional"
                variant="default"
                run={run("to_be_paid")}
              />
            </div>
          ) : (
            <button type="button" className="text-xs underline" onClick={() => setSaid({})}>
              Close
            </button>
          )}
        </div>
      )}
    </>
  );
}
