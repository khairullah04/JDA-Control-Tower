"use client";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { verifyListInvoice } from "./actions";

/** An incomplete List invoice, as the Incomplete tab shows it (plain values only: this crosses to the browser). */
export type IncompleteRow = {
  key: string;
  invoiceNo: string;
  partner: string;
  project: string;
  invoiceDate: string; // YYYY-MM-DD, or "" when the List's date is missing or could not be read
  amount: string;
  amountWithTax: string | null; // null: the List has no "with tax" column
  currency: string;
  description: string;
  proofs: string; // one per line: "name | link"
  missing: string[];
};

// Which field each "missing" line is about, so that field is marked.
const FIELD_OF: [RegExp, string][] = [
  [/^Invoice No\./, "invoiceNo"],
  [/^Partner/, "partner"],
  [/^Project/, "project"],
  [/^Invoice date/i, "invoiceDate"],
  [/^Amount with tax/, "amountWithTax"],
  [/^Amount/, "amount"],
  [/^Currency/, "currency"],
  [/^Description/, "description"],
  [/^Supporting documents/, "proofs"],
];

// One incomplete invoice: fill in what is missing, then Verify. Complete, it goes into the tracker and the page
// opens the Ready tab with it there (owner, 2026-12-08). Not complete, nothing is saved and what is still
// missing is said; what was typed stays.
export function VerifyForm({ jdaId, row, projects }: { jdaId: string; row: IncompleteRow; projects: string[] }) {
  const router = useRouter();
  const bad = new Set(row.missing.flatMap((m) => FIELD_OF.filter(([re]) => re.test(m)).map(([, f]) => f)));
  const id = (f: string) => `${row.key}-${f}`;
  const field = (f: string, label: string, input: React.ReactNode) => (
    <div className="space-y-1">
      <Label htmlFor={id(f)} className={cn(bad.has(f) && "text-red-800")}>
        {label} *{bad.has(f) && " (missing or wrong)"}
      </Label>
      {input}
    </div>
  );
  const mark = (f: string) => cn(bad.has(f) && "border-red-500 bg-red-50");
  const name = row.invoiceNo || "(no number)";
  return (
    <section aria-label={`Complete ${name}`} className="rounded-lg border bg-white p-4">
      <h3 className="font-semibold">{name}</h3>
      <p className="mb-3 text-sm text-red-800">Missing: {row.missing.join("; ")}.</p>
      <ActionForm
        action={verifyListInvoice.bind(null, jdaId, row.key)}
        submit="Verify"
        onSaved={() => {
          // the number as verified (it may have been filled in or corrected here)
          const typed = (document.getElementById(id("invoiceNo")) as HTMLInputElement | null)?.value.trim();
          router.push(`/list?jda=${jdaId}&view=ready&added=${encodeURIComponent(typed || row.invoiceNo)}`);
          router.refresh();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {field(
            "invoiceNo",
            "Invoice No.",
            <Input id={id("invoiceNo")} name="invoiceNo" defaultValue={row.invoiceNo} className={mark("invoiceNo")} />,
          )}
          {field(
            "partner",
            "Partner (vendor)",
            <Input id={id("partner")} name="partner" defaultValue={row.partner} className={mark("partner")} />,
          )}
          {field(
            "project",
            "Project",
            <select
              id={id("project")}
              name="project"
              defaultValue={row.project}
              className={cn("h-9 w-full rounded-md border bg-white px-2 text-sm", mark("project"))}
            >
              <option value="">Choose a project</option>
              {row.project && !projects.includes(row.project.toUpperCase()) && (
                <option value={row.project}>{row.project} (not a project of this JDA)</option>
              )}
              {projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>,
          )}
          {field(
            "invoiceDate",
            "Invoice date",
            <Input
              id={id("invoiceDate")}
              name="invoiceDate"
              type="date"
              defaultValue={row.invoiceDate}
              className={mark("invoiceDate")}
            />,
          )}
          {field(
            "amount",
            row.amountWithTax === null ? "Amount" : "Amount before tax",
            <Input id={id("amount")} name="amount" defaultValue={row.amount} className={mark("amount")} />,
          )}
          {row.amountWithTax !== null &&
            field(
              "amountWithTax",
              "Amount with tax",
              <Input
                id={id("amountWithTax")}
                name="amountWithTax"
                defaultValue={row.amountWithTax}
                className={mark("amountWithTax")}
              />,
            )}
          {field(
            "currency",
            "Currency (e.g. MYR, USD)",
            <Input id={id("currency")} name="currency" defaultValue={row.currency} className={mark("currency")} />,
          )}
          {field(
            "description",
            "Description",
            <Input
              id={id("description")}
              name="description"
              defaultValue={row.description}
              className={mark("description")}
            />,
          )}
        </div>
        {field(
          "proofs",
          "Supporting documents (one per line: name | link)",
          <Textarea
            id={id("proofs")}
            name="proofs"
            rows={2}
            defaultValue={row.proofs}
            placeholder="Invoice | https://petronas.sharepoint.com/…"
            className={mark("proofs")}
          />,
        )}
      </ActionForm>
    </section>
  );
}
