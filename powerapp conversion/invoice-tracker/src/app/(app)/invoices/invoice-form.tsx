"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { JDAS } from "@/lib/jdas";
import { saveInvoice } from "./actions";

// Entering or editing an invoice. The amount is before tax, in its own currency; the tax rate defaults to
// the register's. The status is never set here: it follows the approval steps and CJI3.
type Project = { id: string; jdaId: string; name: string };
export type InvoiceValues = Partial<Record<string, string>>;
const select = "h-9 w-full rounded-md border bg-white px-3 text-sm";

export function InvoiceForm({
  projects,
  values = {},
  id = "",
  updatedAt = "",
  locked = false,
}: {
  projects: Project[];
  values?: InvoiceValues;
  id?: string;
  updatedAt?: string;
  locked?: boolean;
}) {
  const [jda, setJda] = useState(values.jdaId ?? "");
  const [currency, setCurrency] = useState(values.currency ?? "MYR");
  const field = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} defaultValue={values[name] ?? ""} {...props} />
    </div>
  );
  return (
    <ActionForm
      action={saveInvoice.bind(null, id, updatedAt)}
      submit={id ? "Save changes" : "Save invoice"}
      resetOnOk={!id}
    >
      {locked && (
        <p className="text-sm text-amber-800">
          This invoice is Paid: its amounts, month and project come from CJI3 and are locked.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="jdaId">JDA</Label>
          <select
            id="jdaId"
            name="jdaId"
            className={select}
            value={jda}
            onChange={(e) => setJda(e.target.value)}
            disabled={locked}
            required
          >
            <option value="">Choose…</option>
            {JDAS.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="projectId">Project</Label>
          <select
            id="projectId"
            name="projectId"
            className={select}
            defaultValue={values.projectId ?? ""}
            disabled={locked}
            required
          >
            <option value="">{jda ? "Choose…" : "Please select the JDA first"}</option>
            {projects
              .filter((p) => p.jdaId === jda)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
        {field("partner", "Partner (short name, e.g. IBM)", { required: true, maxLength: 40 })}
        {field("vendor", "Vendor (as printed on the invoice)")}
        {field("invoiceNo", "Invoice number", { required: true })}
        {field("documentDate", "Invoice date", { type: "date", required: true })}
        {field("month", "Payment month (if not the invoice's)", { type: "month", disabled: locked })}
        {field("dueDate", "Due date", { type: "date" })}
        <div className="space-y-1">
          <Label htmlFor="currency">Currency</Label>
          <Input
            id="currency"
            name="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            maxLength={3}
            required
            disabled={locked}
          />
        </div>
        {field("amount", `Amount before tax (${currency || "currency"})`, {
          inputMode: "decimal",
          required: true,
          disabled: locked,
        })}
        {/* no rate to MYR: an invoice stays in its own currency until CJI3 pays it (owner, 2026-12-08) */}
        {field("taxRate", "Tax rate % (empty: the register's)", { inputMode: "decimal", disabled: locked })}
        {field("fileUrl", "Link to the invoice file", { type: "url" })}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="description">Description</Label>
          <Textarea
            id="description"
            name="description"
            defaultValue={values.description ?? ""}
            maxLength={1000}
            rows={2}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="remarks">Remarks</Label>
          <Textarea id="remarks" name="remarks" defaultValue={values.remarks ?? ""} maxLength={1000} rows={2} />
        </div>
      </div>
    </ActionForm>
  );
}
