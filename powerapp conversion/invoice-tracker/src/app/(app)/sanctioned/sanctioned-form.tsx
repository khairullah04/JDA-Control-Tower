"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { JDAS } from "@/lib/jdas";
import { addSanctioned, saveSanctioned } from "./actions";

// Entering a sanctioned amount (the plan), or editing one month's. A new one can cover a run of months:
// each month gets the amount, or the amount is the total, shared out evenly to the sen.
type Project = { id: string; jdaId: string; name: string };
const select = "h-9 w-full rounded-md border bg-white px-3 text-sm";

export function SanctionedForm({
  projects,
  values = {},
  id = "",
  updatedAt = "",
}: {
  projects: Project[];
  values?: Partial<Record<string, string>>;
  id?: string;
  updatedAt?: string;
}) {
  const [jda, setJda] = useState(values.jdaId ?? "");
  const [currency, setCurrency] = useState(values.currency ?? "MYR");
  const [toMonth, setToMonth] = useState("");
  const field = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} defaultValue={values[name] ?? ""} {...props} />
    </div>
  );
  return (
    <ActionForm
      action={id ? saveSanctioned.bind(null, id, updatedAt) : addSanctioned}
      submit={id ? "Save changes" : "Save sanctioned amount"}
      resetOnOk={!id}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="jdaId">JDA</Label>
          <select
            id="jdaId"
            name="jdaId"
            className={select}
            value={jda}
            onChange={(e) => setJda(e.target.value)}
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
          <select id="projectId" name="projectId" className={select} defaultValue={values.projectId ?? ""} required>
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
        {field("month", id ? "Month" : "Month (the first, for a run of months)", { type: "month", required: true })}
        {!id && (
          <div className="space-y-1">
            <Label htmlFor="toMonth">Last month (only for a run of months)</Label>
            <Input
              id="toMonth"
              name="toMonth"
              type="month"
              value={toMonth}
              onChange={(e) => setToMonth(e.target.value)}
            />
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="currency">Currency</Label>
          <Input
            id="currency"
            name="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            maxLength={3}
            required
          />
        </div>
        {field("amount", `Amount before tax (${currency || "currency"})`, { inputMode: "decimal", required: true })}
        {currency && currency !== "MYR" && field("rate", `Rate: MYR for 1 ${currency}`, { inputMode: "decimal" })}
        {field("taxRate", "Tax rate % (empty: the register's)", { inputMode: "decimal" })}
      </div>
      {!id && toMonth && (
        <fieldset className="space-y-1 text-sm">
          <legend className="font-medium">For a run of months, the amount is</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="split" value="each" defaultChecked /> what each month gets
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="split" value="total" /> the total, shared out evenly over the months
          </label>
        </fieldset>
      )}
      <div className="space-y-1">
        <Label htmlFor="mvp">MVP / deliverable</Label>
        <Input
          id="mvp"
          name="mvp"
          defaultValue={values.mvp ?? ""}
          maxLength={200}
          placeholder="e.g. MVP 1: Seismic Data Lake"
          className="max-w-xl"
        />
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
