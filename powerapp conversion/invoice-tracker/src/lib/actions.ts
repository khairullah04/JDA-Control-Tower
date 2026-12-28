import "server-only";
import { revalidatePath } from "next/cache";
import { FinanceError } from "@/lib/data/base";
import { reportError, sorry } from "@/lib/errors/report";
import { requireUser } from "@/lib/auth/session";
import type { SessionUser } from "@/lib/auth/session";

// What every form gets back from the server: a message to show, and for a refusal, the reasons.
// `version`: when the page it saved was saved (a form that stays open edits that version next).
export type ActionResult = { ok?: string; error?: string; details?: string[]; at?: number; version?: string };

// Every action starts by checking who is signed in (never trusting the page it came from), runs the work,
// and turns a refusal into a message. Anything else goes into the error log, and the person is told to try
// again and given the reference to report.
export async function act(
  work: (user: SessionUser) => Promise<string | void | { ok: string; version: string }>,
  ...paths: string[]
): Promise<ActionResult> {
  const user = await requireUser();
  try {
    const done = await work(user);
    for (const p of paths) revalidatePath(p);
    if (done && typeof done === "object") return { ok: done.ok, version: done.version, at: Date.now() };
    return { ok: done || "Saved.", at: Date.now() };
  } catch (e) {
    if (e instanceof FinanceError) return { error: e.message, details: e.details, at: Date.now() };
    const ref = await reportError(e, { where: "action", what: paths[0] ?? "", by: user.email });
    return { error: sorry(ref), at: Date.now() };
  }
}

export const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
