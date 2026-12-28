"use client";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { JDAS } from "@/lib/jdas";
import { addProject, saveTaxRate } from "./actions";

export function ProjectForm() {
  return (
    <ActionForm action={addProject} submit="Add project" resetOnOk className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label htmlFor="jdaId">JDA</Label>
        <select
          id="jdaId"
          name="jdaId"
          className="h-9 rounded-md border bg-white px-3 text-sm"
          required
          defaultValue=""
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
        <Label htmlFor="name">Project code (e.g. AA)</Label>
        <Input id="name" name="name" required maxLength={20} className="w-40" />
      </div>
    </ActionForm>
  );
}

export function TaxRateForm({ percent }: { percent: string }) {
  return (
    <ActionForm action={saveTaxRate} submit="Save tax rate" className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label htmlFor="taxRate">Tax rate %</Label>
        <Input id="taxRate" name="taxRate" defaultValue={percent} inputMode="decimal" required className="w-32" />
      </div>
    </ActionForm>
  );
}
