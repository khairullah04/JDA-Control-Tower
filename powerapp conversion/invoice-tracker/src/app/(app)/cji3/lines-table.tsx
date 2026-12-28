"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/actions";
import { MATCH_LABEL, type MatchState } from "@/lib/finance/cji3";
import { money } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { matchLine } from "./actions";

// The lines of one file group, each with what became of it, and matching by hand: choose the invoice a
// line pays, or undo a match. The server checks every match (approved, same file group, complete).
export type LineRow = {
  id: string;
  postingDate: string;
  reference: string;
  documentType: string;
  wbs: string;
  coObject: string;
  currency: string;
  valueTranMinor: number | null;
  myrMinor: number | null;
  matchState: MatchState;
  invoiceId: string;
  invoiceNo: string;
  candidateIds: string[];
};
export type InvoiceOption = { id: string; label: string };

const TONE: Partial<Record<MatchState, string>> = {
  paid: "text-emerald-800",
  linked: "text-emerald-800",
  manual: "text-emerald-800",
  amount_differs: "text-red-800",
  vendor_differs: "text-red-800",
  ambiguous: "text-amber-800",
  none: "text-amber-800",
};

export function LinesTable({ rows, invoices }: { rows: LineRow[]; invoices: InvoiceOption[] }) {
  return (
    <div className="rounded-lg border bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Posted</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead>WBS / CO object</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="text-right">MYR, taxed</TableHead>
            <TableHead>What became of it</TableHead>
            <TableHead>Invoice</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.postingDate}</TableCell>
              <TableCell className="font-medium">{l.reference || "—"}</TableCell>
              <TableCell>
                {l.wbs}
                {l.coObject && <span className="block text-xs text-zinc-500">{l.coObject}</span>}
              </TableCell>
              <TableCell>{l.documentType}</TableCell>
              <TableCell className="text-right font-mono">{money(l.valueTranMinor, l.currency)}</TableCell>
              <TableCell className="text-right font-mono">{l.myrMinor == null ? "—" : money(l.myrMinor)}</TableCell>
              <TableCell className={`max-w-64 text-sm whitespace-normal ${TONE[l.matchState] ?? "text-zinc-700"}`}>
                {MATCH_LABEL[l.matchState]}
              </TableCell>
              <TableCell>
                <Match line={l} invoices={invoices} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Match({ line, invoices }: { line: LineRow; invoices: InvoiceOption[] }) {
  const [chosen, setChosen] = useState("");
  const [state, setState] = useState<ActionResult>({});
  const [pending, start] = useTransition();
  const run = (invoiceId: string) => start(async () => setState(await matchLine(line.id, invoiceId)));
  // the invoices this line could pay first (same Reference), then every other one
  const likely = invoices.filter((i) => line.candidateIds.includes(i.id));
  const others = invoices.filter((i) => !line.candidateIds.includes(i.id));
  return (
    <div className="space-y-1">
      {line.invoiceId ? (
        <div className="flex items-center gap-2">
          <Link href={`/invoices/${line.invoiceId}`} className="font-medium underline">
            {line.invoiceNo || "(no number)"}
          </Link>
          <Button size="xs" variant="outline" disabled={pending} onClick={() => run("")}>
            Undo match
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <select
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
            aria-label={`Invoice paid by the line ${line.reference || line.wbs}`}
            className="h-7 max-w-56 rounded-md border bg-white px-2 text-xs"
          >
            <option value="">Choose an invoice…</option>
            {likely.length > 0 && (
              <optgroup label="Same Reference">
                {likely.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={likely.length ? "Others" : "Invoices"}>
              {others.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </optgroup>
          </select>
          <Button size="xs" disabled={pending || !chosen} onClick={() => run(chosen)}>
            Match
          </Button>
        </div>
      )}
      {state.error && (
        <p role="alert" className="max-w-72 text-xs whitespace-normal text-red-800">
          {state.error}
        </p>
      )}
    </div>
  );
}
