"use client";
import Link from "next/link";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { StatusBadge } from "@/components/bits";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Status } from "@/lib/finance/core";
import { sendRequest } from "./actions";

/** A List item as the table shows it (plain values only: this crosses to the browser). */
export type RequestRow = {
  key: string;
  invoiceNo: string;
  partner: string;
  amount: string;
  description: string;
  proofs: { label: string; url: string }[];
  missing: string[];
  cannot: string[]; // what is missing (the Incomplete tab)
  invoiceId: string;
  status?: Status;
  stage: string;
  incomplete: boolean;
  settled: boolean; // approved, paid or rejected: nothing left to ask
  emailed: string;
  written: string;
};

// The JDA's Ready invoices (nothing missing), to tick, and who the request goes to. The others are on the
// Incomplete tab (owner, 2026-12-08).
export function RequestForm({
  jdaId,
  rows,
  defaults,
  sendsItself,
}: {
  jdaId: string;
  rows: RequestRow[];
  defaults: { to: string; cc: string; leadName: string; senderName: string; senderTitle: string };
  sendsItself: boolean;
}) {
  const can = rows.filter((r) => !r.cannot.length && !r.settled);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const toggle = (key: string, on: boolean) =>
    setTicked((before) => {
      const next = new Set(before);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  return (
    <ActionForm
      action={sendRequest.bind(null, jdaId)}
      submit={sendsItself ? "Send the approval request" : "Write the approval request"}
    >
      <div className="rounded-lg border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <input
                  type="checkbox"
                  aria-label="Choose every invoice that can be emailed"
                  checked={can.length > 0 && can.every((r) => ticked.has(r.key))}
                  onChange={(e) => setTicked(new Set(e.target.checked ? can.map((r) => r.key) : []))}
                />
              </TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Partner</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Documents</TableHead>
              <TableHead>In the tracker</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell>
                  <input
                    type="checkbox"
                    name="key"
                    value={r.key}
                    aria-label={`Choose invoice ${r.invoiceNo || "(no number)"}`}
                    disabled={!!r.cannot.length || r.settled}
                    checked={ticked.has(r.key)}
                    onChange={(e) => toggle(r.key, e.target.checked)}
                  />
                </TableCell>
                <TableCell className="font-medium">
                  {r.invoiceId ? (
                    <Link href={`/invoices/${r.invoiceId}`} className="underline">
                      {r.invoiceNo}
                    </Link>
                  ) : (
                    r.invoiceNo || "(no number)"
                  )}
                </TableCell>
                <TableCell>{r.partner}</TableCell>
                <TableCell className="text-right font-mono whitespace-nowrap">{r.amount}</TableCell>
                <TableCell className="max-w-64 whitespace-normal">{r.description}</TableCell>
                <TableCell>
                  {r.proofs.length
                    ? r.proofs.map((p, i) => (
                        <a
                          key={p.url}
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mr-2 underline"
                        >
                          {p.label || `Document ${i + 1}`}
                        </a>
                      ))
                    : "None"}
                </TableCell>
                <TableCell>
                  {r.invoiceId ? (
                    <>
                      <StatusBadge status={r.status} />
                      <span className="ml-2 text-xs text-zinc-500">{r.stage}</span>
                    </>
                  ) : (
                    <span className="text-xs text-zinc-500">Not yet</span>
                  )}
                  {r.emailed && <p className="text-xs text-zinc-500">Emailed {r.emailed}</p>}
                  {r.written && <p className="text-xs text-amber-800">Email written {r.written}, not yet sent</p>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <p className="text-sm" aria-live="polite">
        {ticked.size} chosen.{" "}
        <span className="text-zinc-600">
          Every invoice here is complete, in the List and in the tracker. Invoices missing anything are on the
          Incomplete tab, with what is missing.
        </span>
      </p>

      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="to">To (the Project Lead) *</Label>
          <Input id="to" name="to" defaultValue={defaults.to} placeholder="name@petronas.com" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cc">CC (separate several with a comma)</Label>
          <Input id="cc" name="cc" defaultValue={defaults.cc} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="leadName">Project Lead&apos;s name, as addressed (e.g. Puan Ina) *</Label>
          <Input id="leadName" name="leadName" defaultValue={defaults.leadName} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="senderName">Your full name (the signature) *</Label>
          <Input id="senderName" name="senderName" defaultValue={defaults.senderName} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="senderTitle">Your designation (under your name) *</Label>
          <Input
            id="senderTitle"
            name="senderTitle"
            defaultValue={defaults.senderTitle}
            placeholder="e.g. Executive, JDA Programme"
            required
          />
        </div>
      </div>
      <p className="max-w-3xl text-xs text-zinc-600">
        {sendsItself
          ? "The email is sent at once, and the chosen invoices become Pending Lead approval."
          : "Nothing is sent from here. The email is written and kept below, for you to download, check and send from Outlook."}{" "}
        CC is optional; everything marked * is needed.
      </p>
    </ActionForm>
  );
}
