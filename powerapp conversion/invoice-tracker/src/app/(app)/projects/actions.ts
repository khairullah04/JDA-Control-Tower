"use server";
import { act, text, type ActionResult } from "@/lib/actions";
import { createProject } from "@/lib/data/projects";
import { setTaxRate } from "@/lib/data/settings";

export async function addProject(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return act(async (user) => {
    const p = await createProject(text(form, "jdaId"), text(form, "name"), user.email);
    return `Project ${p.name} added.`;
  }, "/projects");
}

export async function saveTaxRate(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  return act(async (user) => {
    await setTaxRate(text(form, "taxRate"), user.email);
    return "Saved. New records use this rate; records already entered keep theirs.";
  }, "/projects");
}
