import "server-only";
import { db } from "@/lib/firebase/admin";
import { isJdaId, JDAS } from "@/lib/jdas";
import { audit, COLL, FinanceError, now, ref, transact } from "./base";
import { withTimeLimit } from "./time-limit";

// A JDA's projects (AA, AB, CA…): what invoices and sanctioned amounts are booked to. Saved by the server
// only, with an audit line (the previous system let browsers write them: reviews SWE-10).
export type Project = { id: string; jdaId: string; name: string; createdAt: string; createdBy: string };

const code = (name: string) => name.trim().toUpperCase();
export const projectId = (jdaId: string, name: string) => `${jdaId}_${code(name).replace(/[^A-Z0-9]/g, "")}`;

export async function createProject(jdaId: string, name: string, actor: string): Promise<Project> {
  if (!isJdaId(jdaId)) throw new FinanceError("Please select a JDA.");
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/.test(name.trim()))
    throw new FinanceError("A project code is 1 to 20 letters, digits, spaces or dashes, e.g. AA.");
  const id = projectId(jdaId, name);
  return transact(async (tx) => {
    if ((await tx.get(ref(COLL.projects, id))).exists)
      throw new FinanceError(`${JDAS.find((j) => j.id === jdaId)?.name} already has a project ${code(name)}.`);
    const project: Project = { id, jdaId, name: code(name), createdAt: now(), createdBy: actor };
    tx.set(ref(COLL.projects, id), project);
    audit(tx, {
      by: actor,
      kind: "project",
      entityId: id,
      ref: `Project ${project.name}`,
      jdaId,
      projectId: id,
      action: "create",
      changes: [{ field: "Project", old: "", new: project.name }],
    });
    return project;
  });
}

export async function listProjects(jdaId?: string): Promise<Project[]> {
  const query = jdaId ? db().collection(COLL.projects).where("jdaId", "==", jdaId) : db().collection(COLL.projects);
  const snap = await withTimeLimit(query.get());
  return snap.docs
    .map((d) => d.data() as Project)
    .sort((a, b) => a.jdaId.localeCompare(b.jdaId) || a.name.localeCompare(b.name));
}
