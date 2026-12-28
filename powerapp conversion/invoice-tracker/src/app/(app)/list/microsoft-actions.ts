"use server";
import { revalidatePath } from "next/cache";
import { listDirect, microsoftSignIn } from "@/lib/adapters";
import { requireUser } from "@/lib/auth/session";
import { FinanceError } from "@/lib/data/base";
import { refreshListPull } from "@/lib/data/list";
import { reportError, sorry } from "@/lib/errors/report";

// The person's own Microsoft sign-in, for reading the List (LIST_SOURCE=signin; src/lib/adapters/microsoft-user.ts).

export type SignInStep =
  | { state: "waiting"; code?: string; link?: string; until?: string; every?: number }
  | { state: "in"; message: string }
  | { state: "out"; error?: string };

async function step(work: (email: string) => Promise<SignInStep>): Promise<SignInStep> {
  const user = await requireUser();
  try {
    return await work(user.email);
  } catch (e) {
    if (e instanceof FinanceError) return { state: "out", error: e.message };
    return { state: "out", error: sorry(await reportError(e, { where: "action", what: "/list", by: user.email })) };
  }
}
const signIn = () => {
  const s = microsoftSignIn();
  if (!s) throw new FinanceError("Signing in to Microsoft is not switched on here (LIST_SOURCE=signin).");
  return s;
};

export async function startMicrosoftSignIn(): Promise<SignInStep> {
  return step((email) => signIn().start(email));
}

// Asked every few seconds by the page while the person signs in at Microsoft. Once they have, the List is
// read at once with their access.
export async function checkMicrosoftSignIn(): Promise<SignInStep> {
  return step(async (email) => {
    const out = await signIn().check(email);
    if (out.state === "waiting") return { state: "waiting" };
    if (out.state === "out") return { state: "out", error: out.problem };
    const read = await refreshListPull(listDirect(email)!, email, { force: true });
    revalidatePath("/list");
    return {
      state: "in",
      message: read.problem
        ? `Signed in as ${out.account}, but the List could not be read: ${read.problem}`
        : `Signed in as ${out.account}. The List has been read.`,
    };
  });
}

export async function signOutOfMicrosoft(): Promise<SignInStep> {
  return step(async (email) => {
    await signIn().signOut(email);
    revalidatePath("/list");
    return { state: "out" };
  });
}
