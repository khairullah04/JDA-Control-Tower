"use client";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readList } from "./actions";

// Reading the List: "Read again" reads it where it lives (Microsoft Graph); "file" uploads this week's
// file (Markdown, or an export). Either replaces the last reading; neither changes an invoice.
export function ReadForm({ mode }: { mode: "direct" | "file" }) {
  return (
    <ActionForm action={readList} submit={mode === "direct" ? "Read again" : "Read this file"} resetOnOk>
      {mode === "file" && (
        <div className="space-y-1">
          <Label htmlFor="file">This week&apos;s List file (Markdown .md, or .xlsx or .csv; up to 4 MB)</Label>
          <Input id="file" name="file" type="file" accept=".md,.markdown,.xlsx,.csv" required className="max-w-md" />
          <p className="text-xs text-zinc-600">
            A Markdown file with a table of the invoices: columns for the invoice number, partner, project, invoice
            date, amount and JDA (supporting documents as links, [name](https://…)).{" "}
            <a href="/templates/list-weekly.md" download className="underline">
              Download a template
            </a>
            .
          </p>
        </div>
      )}
    </ActionForm>
  );
}
